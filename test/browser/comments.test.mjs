// TC-EDT-25 the field for comments beside the text, on the trial edition under
// test/editions/comments, opened as a folder: the list in the order of the
// text with the comments at the caret, a comment written while the text stays
// usable, a note that stays open in a work file beside the document and is
// finished later in one undo step, the open notes with a filter, a search
// over the folder, comments to review after a change of their words, a note
// whose words are gone, and a work file somebody else changed or that cannot
// be written.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { FONTS, launch, openEditor, save, startServer, WIDE_FONT } from "./harness.mjs";

const DIR = join(import.meta.dirname, "..", "editions", "comments");
const DATA = join(DIR, "data");
/** @type {Record<string, string>} */
const FILES = {};
for (const name of await readdir(DATA)) if (name.endsWith(".xml")) FILES[name] = (await readFile(join(DATA, name), "utf8")).replace(/\r\n/g, "\n");

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
before(async () => {
  browser = await launch();
  server = await startServer(DIR);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** A directory picker over a flat folder held in the page, whose files `__folder` shows and changes. @param {Record<string, string>} files */
const picker = (files) => (/** @type {import("playwright").BrowserContext} */ context) =>
  context.addInitScript((files) => {
    const w = /** @type {any} */ (window);
    sessionStorage.setItem("teicrafter-comments:pseudonym-declined", "1");
    let clock = 1761800000000;
    /** @type {Record<string, number>} */
    const times = {};
    const folder = (w.__folder = { files, fail: "", slow: null, put: (/** @type {string} */ n, /** @type {string} */ text) => void ((files[n] = text), (times[n] = clock += 1000)) });
    const file = (/** @type {string} */ n) => ({
      kind: "file",
      name: n,
      getFile: async () => (n === "wetter.xml" && (await folder.slow), new File([files[n]], n, { lastModified: times[n] ?? 1761800000000 })),
      createWritable: async () => {
        if (folder.fail === n) throw new DOMException("Die Platte ist voll.", "QuotaExceededError");
        let pending = "";
        return { write: async (/** @type {any} */ d) => void (pending = typeof d === "string" ? d : new TextDecoder("utf-8", { ignoreBOM: true }).decode(d)), close: async () => folder.put(n, pending), abort: async () => {} };
      },
    });
    w.showDirectoryPicker = async () => ({
      kind: "directory",
      name: "garten",
      async *values() {
        for (const n of Object.keys(files)) yield file(n);
      },
      getDirectoryHandle: async () => {
        throw new DOMException("missing", "NotFoundError");
      },
      getFileHandle: async (/** @type {string} */ n, /** @type {any} */ options) => {
        if (!(n in files)) {
          if (!options?.create) throw new DOMException("missing", "NotFoundError");
          folder.put(n, "");
        }
        return file(n);
      },
    });
  }, files);

/** Opens a document of the folder in the text view, with the field for comments. @param {Record<string, string>} [more] @param {any} [options] */
async function openGarden(more = {}, options = {}) {
  const app = await openEditor(browser, server.origin, { expected: [], prepare: picker({ ...FILES, ...more }), ...options });
  const { page } = app;
  await page.click("#start-docs");
  await page.click("#docs-folder");
  await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 2);
  await page.locator("#docs-list .doc-item", { hasText: "erstes Blatt" }).click();
  await page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text", null, { timeout: 15000 });
  await page.click("#column-comments");
  await page.waitForFunction(() => !!document.querySelector("#comment-list .comment-row") && !document.getElementById("comment-count")?.textContent);
  return app;
}

/** The files of the folder. @param {import("playwright").Page} page @returns {Promise<Record<string, string>>} */
const disk = (page) => page.evaluate(() => /** @type {any} */ (window).__folder.files);
/** The notes in the work file. @param {import("playwright").Page} page @returns {Promise<any[]>} */
const notes = async (page) => JSON.parse((await disk(page))["garten.work.json"] || "{}").notes ?? [];
/** The rows of the list: the words, the place, the text. @param {import("playwright").Page} page */
const rows = (page) => page.$$eval("#comment-list .comment-row", (all) => all.map((r) => r.querySelector(".comment-words")?.textContent ?? ""));

/** Selects the words from the one with an identifier to another, as a drag over them would. @param {import("playwright").Page} page @param {string} first @param {string} [last] */
const selectWords = (page, first, last = first) =>
  page.evaluate(
    async ([first, last]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const doc = view.state.doc.toString();
      const from = doc.indexOf(">", doc.indexOf(`xml:id="${first}"`)) + 1;
      const to = doc.indexOf("</w>", doc.indexOf(`xml:id="${last}"`));
      view.dispatch({ selection: { anchor: from, head: to }, userEvent: "select" });
      view.focus();
    },
    [first, last],
  );
/** Changes the text of the document, only where it differs, as typing would. @param {import("playwright").Page} page @param {string} from @param {string} to */
const replace = (page, from, to) =>
  page.evaluate(
    async ([from, to]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const at = view.state.doc.toString().indexOf(from);
      if (at < 0) throw new Error(`no ${from}`);
      let a = 0;
      while (a < Math.min(from.length, to.length) && from[a] === to[a]) a++;
      let z = 0;
      while (z < Math.min(from.length, to.length) - a && from.at(-1 - z) === to.at(-1 - z)) z++;
      view.dispatch({ changes: { from: at + a, to: at + from.length - z, insert: to.slice(a, to.length - z) }, userEvent: "app" });
      if (!view.state.doc.toString().includes(to)) throw new Error(`refused ${to}: ${document.getElementById("xml-status")?.textContent}`);
    },
    [from, to],
  );
const said = (/** @type {import("playwright").Page} */ page, /** @type {RegExp} */ pattern) => page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.textContent ?? ""), pattern.source);

test("TC-EDT-25 the list stands in the order of the text, a row leads to its passage, and the passage at the caret shows its comments", { timeout: 60000 }, async () => {
  const app = await openGarden();
  const { page, errors } = app;
  try {
    assert.equal(await page.locator("#column-comments").textContent(), "Kommentare");
    assert.deepEqual(await rows(page), ["Pastinaken", "noch klamm", "Miete"]);
    assert.equal(await page.locator(".comment-row[data-page]").count(), 2, "the comments of the page in view are marked");
    await page.locator(".comment-row", { hasText: "Miete" }).locator("button").first().click();
    await page.waitForFunction(() => /Grube für Rüben/.test(document.querySelector(".comment-here")?.textContent ?? ""));
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest("#editor")));
    await page.waitForFunction(() => document.querySelectorAll(".comment-row[data-page]").length === 1);
    // By keyboard: from the search into the list and along it.
    await page.fill("#comment-search", "");
    await page.focus("#comment-search");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement?.closest(".comment-row")?.querySelector(".comment-words")?.textContent), "noch klamm");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-01 a letter typed in a commented word hands the workers the edit and has neither the document nor its files read again", { timeout: 60000 }, async () => {
  const app = await openGarden();
  const { page, errors } = app;
  try {
    const type = (/** @type {string} */ letter) =>
      page.evaluate(async (l) => {
        const { EditorView } = await import(new URL("core/vendor/codemirror/codemirror.js", document.baseURI).href);
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
        const at = view.state.doc.toString().indexOf("</w>", view.state.doc.toString().indexOf('xml:id="g5"'));
        view.focus();
        view.dispatch({ changes: { from: at, insert: l }, selection: { anchor: at + 1 }, userEvent: "input.type" });
      }, letter);
    await page.click("#view-xml");
    await type("a");
    await page.waitForTimeout(2000);
    await page.evaluate(async () => {
      const w = /** @type {any} */ (window);
      w.__whole = [];
      const { EditorState, EditorView } = await import(new URL("core/vendor/codemirror/codemirror.js", document.baseURI).href);
      const { companionsOf } = await import(new URL("core/js/companions.js", document.baseURI).href);
      const state = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor")))).state;
      const files = [state.doc, ...companionsOf(state).map((/** @type {any} */ c) => c.doc)].map((d) => d.length);
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (/** @type {any[]} */ ...given) {
        if (/** @type {unknown[]} */ (Object.values({ ...given[0], ...given[0].request })).some((v) => typeof v === "string" && v.length >= Math.min(...files))) w.__whole.push(`${given[0].kind} posted`);
        return /** @type {any} */ (post).apply(this, given);
      };
      for (const text of new Set([Object.getPrototypeOf(EditorState.create({ doc: "x" }).doc), Object.getPrototypeOf(EditorState.create({ doc: "x\n".repeat(5000) }).doc)])) {
        const slice = text.sliceString;
        text.sliceString = function (/** @type {any[]} */ ...given) {
          const read = slice.apply(this, given);
          if (files.some((n) => read.length === n || read.length === n + 1)) w.__whole.push(`read: ${new Error().stack?.split("\n").slice(2, 7).join(" ")}`);
          return read;
        };
      }
    });
    await page.keyboard.insertText("b");
    await page.waitForTimeout(2500);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__whole), []);
    assert.match(await app.text(), /ab<\/w>/);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 a comment is written beside a text that stays usable, and a note left open and finished later writes the same bytes", { timeout: 90000 }, async () => {
  const plain = (/** @type {string} */ text) => text.replace(/(start|end)_[0-9a-f-]{36}/g, "$1_KEY");
  /** @type {Record<string, string>[]} */
  const saved = [];
  for (const byNote of [false, true]) {
    const app = await openGarden();
    const { page, errors } = app;
    try {
      await selectWords(page, "g16", "g17");
      await page.click("#apparatus-button");
      await page.fill("#comment-writer", "EF");
      if (byNote) {
        // Without kind and text it is a mere mark that a comment is needed.
        await page.click("#comment-keep");
        await said(page, /bleibt offen/);
        const [note] = await notes(page);
        assert.deepEqual([note.from, note.to, note.text, note.by, note.state], ["g16", "g17", "", "EF", "open"]);
        assert.ok(!Number.isNaN(Date.parse(note.at)));
        assert.equal((await disk(page))["garten.xml"], FILES["garten.xml"], "an open note is not in the document");
        assert.equal(await page.locator("#save-state").textContent(), "", "and leaves it unchanged");
        await page.reload();
        await app.close();
        const files = await (async () => ({ "garten.work.json": JSON.stringify({ format: "teicrafter-work", version: 1, document: "garten.xml", notes: [note] }) }))();
        const later = await openGarden(files);
        const p = later.page;
        try {
          await p.locator('[data-shows="notes"]').click();
          assert.match((await p.locator("#comment-count").textContent()) ?? "", /^1 offene Notiz\. .*keine Fehler/);
          await p.locator(".comment-row button").first().click();
          await p.locator(".comment-here [data-note] button", { hasText: "Weiterschreiben" }).click();
          await finish(p);
          assert.equal((await notes(p))[0].state, "open", "until the document is saved the note stays open in the file");
          // One undo takes the comment and the settled note back together.
          await p.keyboard.press("Control+z");
          assert.equal(await later.text(), FILES["garten.xml"]);
          await p.waitForFunction(() => document.querySelector('[data-shows="notes"]')?.textContent?.includes("1"));
          await p.keyboard.press("Control+y");
          await p.waitForFunction(() => document.querySelector('[data-shows="notes"]')?.textContent?.includes("0"));
          await save(p, /Gespeichert/, { state: false });
          await p.waitForFunction(() => /"settled"/.test(/** @type {any} */ (window).__folder.files["garten.work.json"]));
          saved.push(await disk(p));
          assert.deepEqual(later.errors, []);
        } finally {
          await later.close();
        }
      } else {
        // The text stays usable: a word before the passage changes while the comment is written, and undo of the editor is not that of the form.
        await page.locator("#comment-text-0").fill("Halber Satz");
        await replace(page, ">Im</w>", ">Zu</w>");
        assert.equal(await page.inputValue("#comment-text-0"), "Halber Satz");
        await replace(page, ">Zu</w>", ">Im</w>");
        await finish(page);
        await save(page, /Gespeichert/, { state: false });
        saved.push(await disk(page));
        assert.deepEqual(errors, []);
        await app.close();
      }
    } finally {
      await app.close().catch(() => {});
    }
  }
  for (const name of ["garten.xml", "garten.app.xml"]) assert.equal(plain(saved[1][name]), plain(saved[0][name]), name);
  assert.match(saved[0]["garten.app.xml"], /<note xml:lang="de">Man wog im Oktober\. \(EF\)<\/note>/);
  assert.match(plain(saved[0]["garten.xml"]), /<anchor xml:id="start_KEY"><\/anchor><w xml:id="g16">Herbst<\/w>\n +<w xml:id="g17">wogen<\/w><anchor xml:id="end_KEY"><\/anchor>/);

  /** @param {import("playwright").Page} page */
  async function finish(page) {
    await page.click("#comment-enter");
    assert.match((await page.locator("#comment-form-status").textContent()) ?? "", /Art/, "a finished comment needs a kind");
    await page.selectOption("#comment-form-type", "sache");
    await page.fill("#comment-text-0", "Man wog im Oktober.");
    await page.keyboard.press("Control+Enter");
    await page.waitForFunction(() => /** @type {HTMLElement} */ (document.querySelector(".comment-form")).hidden);
  }
});

test("TC-EDT-25 the kind, the text and a missing translation of a comment change in one undo step, and it is deleted with its anchors", { timeout: 60000 }, async () => {
  const app = await openGarden({ "garten.app.xml": FILES["garten.app.xml"].replace('\n        <note xml:lang="en">A clamp is a pit for beets, covered with earth. (AB)</note>', "") });
  const { page, errors } = app;
  const before = (await disk(page))["garten.app.xml"];
  const entries = () =>
    page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { companionsOf } = await import("./core/js/companions.js");
      return companionsOf(/** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor")))).state)[0].doc.toString();
    });
  try {
    await selectWords(page, "g23");
    await page.locator(".comment-here button", { hasText: "Ändern" }).click();
    await page.selectOption("#comment-form-type", "sprache");
    await page.fill("#comment-text-1", "A clamp.");
    await page.click("#comment-enter");
    await said(page, /geändert/);
    assert.equal(await entries(), before.replace('end_g3" type="sache"', 'end_g3" type="sprache"').replace("Rüben. (AB)</note>", 'Rüben. (AB)</note>\n        <note xml:lang="en">A clamp.</note>'));
    await page.keyboard.press("Control+z");
    assert.equal(await entries(), before);
    await page.locator(".comment-here button", { hasText: "Löschen" }).click();
    await said(page, /gelöscht/);
    assert.ok(!(await entries()).includes("start_g3"));
    assert.ok(!(await app.text())?.includes("start_g3"));
    await page.waitForFunction(() => document.querySelectorAll(".comment-row").length === 2);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 comments whose words changed wait for review until somebody confirms them, and a note whose words are gone is kept without a place", { timeout: 60000 }, async () => {
  const work = { format: "teicrafter-work", version: 1, document: "garten.xml", notes: [{ id: "n_1", from: "g32", to: "g32", text: "Wer war sie?", by: "AB", at: "2026-01-02T10:00:00.000Z", state: "open", words: "Nachbarin" }] };
  const app = await openGarden({ "garten.work.json": JSON.stringify(work) });
  const { page, errors } = app;
  try {
    await replace(page, ">klamm<", ">feucht<");
    await page.waitForFunction(() => document.querySelector('[data-shows="review"]')?.textContent?.includes("1"));
    await page.click('[data-shows="review"]');
    assert.match((await page.locator(".comment-row").textContent()) ?? "", /noch feucht.*Vorher stand hier: noch klamm/s);
    // The former words are in the work file, so the review waits for whoever opens the document next.
    await page.waitForFunction(() => /noch klamm/.test(/** @type {any} */ (window).__folder.files["garten.work.json"]));
    await page.locator(".comment-row button", { hasText: "Passt noch" }).click();
    await page.waitForFunction(() => document.querySelector('[data-shows="review"]')?.textContent?.includes("0"));
    await page.waitForFunction(() => /noch feucht/.test(/** @type {any} */ (window).__folder.files["garten.work.json"]));
    await page.click("#view-xml");
    await replace(page, '<w xml:id="g32">Nachbarin</w>', "");
    await page.click('[data-shows="notes"]');
    await page.waitForFunction(() => /Ohne Stelle/.test(document.querySelector(".comment-row")?.textContent ?? ""));
    // A new place is chosen from the text.
    await page.locator(".comment-row button", { hasText: "Weiterschreiben" }).click();
    assert.equal(await page.inputValue("#comment-text-0"), "Wer war sie?");
    await page.click("#comment-enter");
    assert.match((await page.locator("#comment-form-status").textContent()) ?? "", /Wörter im Text auswählen/);
    await selectWords(page, "g30");
    await page.locator(".comment-form button", { hasText: "Auswahl übernehmen" }).click();
    await page.click("#comment-keep");
    await said(page, /bleibt offen/);
    assert.deepEqual((await notes(page)).map((n) => [n.id, n.from, n.text]), [["n_1", "g30", "Wer war sie?"]]);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 the search reads the whole folder, filters by person, and a match opens its document at the passage", { timeout: 60000 }, async () => {
  const note = (/** @type {string} */ id, /** @type {string} */ from, /** @type {string} */ by, /** @type {string} */ text) => ({ id, from, to: from, text, by, at: "2026-01-02T10:00:00.000Z", state: "open" });
  const app = await openGarden({
    "garten.work.json": JSON.stringify({ format: "teicrafter-work", version: 1, document: "garten.xml", notes: [note("n_1", "g1", "AB", "Monat prüfen"), note("n_2", "g7", "CD", "Sorte?")] }),
    "wetter.work.json": JSON.stringify({ format: "teicrafter-work", version: 1, document: "wetter.xml", notes: [note("n_3", "r2", "AB", "Welcher Winter?")] }),
  });
  const { page, errors } = app;
  try {
    await page.selectOption("#comment-scope", "folder");
    await page.waitForFunction(() => document.querySelectorAll(".comment-row").length === 8);
    await page.click('[data-shows="notes"]');
    await page.selectOption("#comment-person", "AB");
    await page.waitForFunction(() => document.querySelectorAll(".comment-row").length === 2);
    await page.click('[data-shows="all"]');
    await page.selectOption("#comment-person", "");
    await page.fill("#comment-search", "reif rüben");
    await page.waitForFunction(() => document.querySelectorAll(".comment-row").length === 1);
    assert.match((await page.locator("#comment-count").textContent()) ?? "", /^1 Treffer von 8\./);
    await page.locator(".comment-row button").first().click();
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("wetter.xml"));
    await page.waitForFunction(() => /Reif schadet/.test(document.querySelector(".comment-here")?.textContent ?? ""), null, { timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 a note of somebody else written meanwhile stays, a write that fails is said and asked about, and without a folder no note is kept", { timeout: 90000 }, async () => {
  const app = await openGarden();
  const { page, errors } = app;
  try {
    const theirs = { format: "teicrafter-work", version: 1, document: "garten.xml", notes: [{ id: "n_t", from: "g2", to: "g2", text: "Von mir", by: "CD", at: "2026-01-02T10:00:00.000Z", state: "open" }] };
    await page.evaluate((text) => /** @type {any} */ (window).__folder.put("garten.work.json", text), JSON.stringify(theirs));
    await selectWords(page, "g4");
    await page.click("#comment-new");
    await page.click("#comment-keep");
    assert.match((await page.locator("#comment-form-status").textContent()) ?? "", /Kürzel oder einen Namen/, "a note names who wrote it");
    await page.fill("#comment-writer", "EF");
    await page.click("#comment-keep");
    await said(page, /bleibt offen/);
    assert.deepEqual((await notes(page)).map((n) => n.by).sort(), ["CD", "EF"]);

    await page.evaluate(() => void (/** @type {any} */ (window).__folder.fail = "garten.work.json"));
    await selectWords(page, "g6");
    await page.click("#comment-new");
    assert.equal(await page.inputValue("#comment-writer"), "EF", "the writer is proposed again");
    await page.click("#comment-keep");
    await page.waitForFunction(() => /noch nicht gespeichert/.test(document.getElementById("comment-trouble")?.textContent ?? ""));
    assert.equal(await page.isVisible(".comment-form"), true, "a note the folder does not hold stays in its form");
    await page.waitForFunction(() => document.getElementById("comment-form-status")?.dataset.state === "error");
    await page.click("#comment-keep");
    await page.waitForFunction(() => document.getElementById("comment-form-status")?.dataset.state === "error");
    await page.click("#docs-button");
    await page.locator("#docs-list .doc-item", { hasText: "Wetter" }).click();
    await page.locator("dialog[open]", { hasText: "Offene Notizen sind noch nicht gespeichert." }).locator("button", { hasText: "Abbrechen" }).click();
    await page.evaluate(() => void (/** @type {any} */ (window).__folder.fail = ""));
    if (await page.locator("#docs-dialog[open]").count()) await page.keyboard.press("Escape");
    await page.locator("#comment-trouble button").click();
    await page.waitForFunction(() => document.getElementById("comment-trouble")?.hidden);
    assert.equal((await notes(page)).length, 3, "a second try writes no second note");
    await page.waitForFunction(() => /** @type {HTMLElement | null} */ (document.querySelector(".comment-form"))?.hidden);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }

  const alone = await openEditor(browser, server.origin, { expected: [], bytes: Buffer.from(FILES["garten.xml"]), name: "garten.xml" });
  try {
    const p = alone.page;
    await p.click("#start-open");
    await p.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text", null, { timeout: 15000 });
    await selectWords(p, "g4");
    await p.click("#apparatus-button");
    assert.equal(await p.locator("#comment-keep").count(), 0);
    assert.match((await p.locator(".comment-form").textContent()) ?? "", /nicht aus einem Ordner geöffnet/);
  } finally {
    await alone.close();
  }
});

test("TC-EDT-25 text written while another document is still being read is not dropped without a question", { timeout: 60000 }, async () => {
  const app = await openGarden();
  const { page } = app;
  try {
    await page.evaluate(() => {
      const f = /** @type {any} */ (window).__folder;
      f.slow = new Promise((go) => (f.go = go));
    });
    await page.click("#docs-button");
    await page.locator("#docs-list .doc-item", { hasText: "Wetter" }).click();
    if (await page.locator("#docs-dialog[open]").count()) await page.keyboard.press("Escape");
    await selectWords(page, "g4");
    await page.click("#comment-new");
    await page.fill("#comment-text-0", "Mitten im Satz");
    await page.evaluate(() => /** @type {any} */ (window).__folder.go());
    await page.locator("dialog[open]").locator("button", { hasText: "Abbrechen" }).click();
    assert.equal(await page.inputValue("#comment-text-0"), "Mitten im Satz");
    assert.match((await page.textContent("#doc-meta")) ?? "", /^garten\.xml/);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 comments that could not be read when the document opened are read after the next edit, which waits for review as a change since the opening", { timeout: 60000 }, async () => {
  const app = await openGarden();
  const { page, errors } = app;
  try {
    await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      w.__fails = true;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (/** @type {any[]} */ ...given) {
        if (w.__fails && given[0].kind === "comments") throw new Error("lost");
        return /** @type {any} */ (post).apply(this, given);
      };
    });
    await page.click("#docs-button");
    await page.locator("#docs-list .doc-item", { hasText: "Wetter" }).click();
    await page.waitForFunction(() => /konnten nicht gelesen werden/.test(document.getElementById("comment-trouble")?.textContent ?? ""), null, { timeout: 15000 });
    await page.evaluate(() => (/** @type {any} */ (window).__fails = false));
    await replace(page, 'xml:id="r11">Reif', 'xml:id="r11">Reife');
    await page.waitForFunction(() => document.querySelectorAll("#comment-list .comment-row").length === 2 && /** @type {HTMLElement} */ (document.getElementById("comment-trouble")).hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => /1/.test(document.querySelector('[data-shows="review"]')?.textContent ?? ""));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

for (const [font, wide] of FONTS) test(`TC-EDT-25 at the width of a phone the button leads to the field below the text, nothing is wider than the window and no control is lower than its smallest target, with ${font}`, { timeout: 60000 }, async () => {
  const app = await openGarden({}, { device: { viewport: { width: 360, height: 740 } } });
  const { page } = app;
  try {
    if (wide) await page.addStyleTag({ content: WIDE_FONT });
    await selectWords(page, "g4");
    await page.click("#apparatus-button");
    await page.waitForFunction(() => {
      const box = document.querySelector(".comment-form")?.getBoundingClientRect();
      return !!box && box.top >= 0 && box.top < innerHeight / 2;
    });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(await page.$$eval(".comment-panel :is(button, input, select, textarea)", (all) => all.filter((x) => /** @type {HTMLElement} */ (x).offsetParent && x.getBoundingClientRect().height < 23.5 && x.getAttribute("type") !== "checkbox").map((x) => x.outerHTML)), []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-25 a comment being written is handed to the program that gives the folder and goes on after a reload (slot folder.open)", { timeout: 60000 }, async () => {
  const edition = await readFile(join(DIR, "edition", "edition.js"), "utf8");
  assert.match(edition, /folder: \{\},/);
  const body = edition.replace(/folder: \{\},/, "folder: { open: async (work) => { globalThis.__work = work; return showDirectoryPicker(); } },");
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body }));
      await picker(FILES)(context);
    },
  });
  const { page, errors } = app;
  const open = async () => (await page.waitForFunction(() => "__work" in window), page.evaluate(() => /** @type {any} */ (window).__work.open("garten.xml")));
  /** @returns {Promise<any>} */
  const pending = () => page.evaluate(() => /** @type {any} */ (window).__work.comment());
  try {
    assert.equal(await open(), true);
    await selectWords(page, "g16", "g17");
    await page.click("#apparatus-button");
    assert.equal(await pending(), null, "an empty form is no work");
    await page.selectOption("#comment-form-type", "sache");
    await page.fill("#comment-text-0", "Halber Satz");
    await page.fill("#comment-writer", "EF");
    const held = await pending();
    assert.deepEqual([held.mode, held.type, held.texts, held.by], ["new", "sache", ["Halber Satz", ""], "EF"]);
    page.on("dialog", (d) => void d.accept());
    await page.reload();
    assert.equal(await open(), true);
    assert.equal(await page.evaluate((held) => /** @type {any} */ (window).__work.resumeComment(held), held), true);
    assert.deepEqual(await pending(), held);
    assert.equal(await page.isVisible("#comment-keep"), true, "it can also be left open as a note");
    await page.click("#comment-enter");
    await page.waitForFunction(() => /** @type {HTMLElement | null} */ (document.querySelector(".comment-form"))?.hidden);
    assert.equal(await pending(), null);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__work.edited()), true);
    await save(page, /Gespeichert/, { state: false });
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__work.edited()), false);
    assert.match((await disk(page))["garten.app.xml"], /Halber Satz \(EF\)/);
    // A comment that already stands is changed in the same way.
    await page.locator(".comment-row", { hasText: "Miete" }).locator("button").first().click();
    await page.locator(".comment-here button", { hasText: "Ändern" }).first().click();
    const text = await page.inputValue("#comment-text-0");
    await page.fill("#comment-text-0", `${text} Mehr`);
    const edit = await pending();
    assert.equal(edit.mode, "edit");
    await page.reload();
    assert.equal(await open(), true);
    assert.equal(await page.evaluate((held) => /** @type {any} */ (window).__work.resumeComment(held), edit), true);
    assert.equal(await page.inputValue("#comment-text-0"), `${text} Mehr`);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
