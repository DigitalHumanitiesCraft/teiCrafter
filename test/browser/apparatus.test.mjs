// TC-EDT-19 a stand-off apparatus in the browser. The trial edition under
// test/editions/codex keeps the comments of a book in its apparatus file, a
// companion: the dialog lists the comments that cover a word, nested and
// shared ones among them, reports a type outside the list and leaves a
// pointer that names nothing to the check of the files, creates a comment,
// also one that crosses another, in one undo step over both files, edits a
// note by its difference and deletes a comment with its anchors, and a save
// writes both files. The trial edition under test/editions/apparatus keeps
// critical notes in the same file and points to them with @target and
// @targetEnd. The SZD test edition names no apparatus and shows no button.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, save, startServer } from "./harness.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const NOTES = join(import.meta.dirname, "..", "editions", "apparatus");
const BOOK = await readFile(join(CODEX, "data", "kodex-kommentar.xml"), "utf8");
const APP = await readFile(join(CODEX, "data", "kodex-kommentar.app.xml"), "utf8");
const CRITICAL = await readFile(join(NOTES, "data", "notes.tei.xml"));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * The book and its apparatus behind the open dialog, chosen together, with a
 * handle per file that records each write, as in companions.test.mjs.
 * @param {import("playwright").BrowserContext} context
 */
const folder = (context) =>
  context.addInitScript(
    ({ files }) => {
      const w = /** @type {any} */ (window);
      sessionStorage.setItem("teicrafter-codex:pseudonym-declined", "1");
      /** @type {Record<string, Uint8Array>} */
      const disk = {};
      for (const [name, text] of Object.entries(files)) disk[name] = new TextEncoder().encode(text);
      /** @type {{ name: string, text: string }[]} */
      const writes = [];
      const handle = (/** @type {string} */ name) => ({
        kind: "file",
        name,
        isSameEntry: async (/** @type {any} */ other) => other?.name === name,
        queryPermission: async () => "granted",
        requestPermission: async () => "granted",
        getFile: async () => new File([disk[name]], name, { lastModified: 1761800000000 + writes.filter((x) => x.name === name).length * 1000 }),
        createWritable: async () => {
          let pending = new Uint8Array();
          return {
            write: async (/** @type {any} */ data) => {
              pending = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
            },
            close: async () => {
              writes.push({ name, text: new TextDecoder().decode(pending) });
              disk[name] = pending;
            },
            abort: async () => {},
          };
        },
      });
      const handles = Object.fromEntries(Object.keys(files).map((n) => [n, handle(n)]));
      w.__writes = writes;
      w.showOpenFilePicker = async () => Object.values(handles);
    },
    { files: { "kodex-kommentar.xml": BOOK, "kodex-kommentar.app.xml": APP } },
  );

/** The texts of the document and of its apparatus file as the editor state holds them. @param {import("playwright").Page} page */
const texts = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { companionsOf } = await import("./core/js/companions.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
    const app = companionsOf(view.state)[0];
    return { doc: view.state.sliceDoc(), app: app ? app.doc.sliceString(0, app.doc.length, app.separator) : null };
  });

/** Selects the first occurrence of a text of the document, or up to the next occurrence of `upTo`, or puts the caret into it. @param {import("playwright").Page} page @param {string} text @param {{ caret?: boolean, upTo?: string }} [options] */
const select = (page, text, { caret = false, upTo = "" } = {}) =>
  page.evaluate(
    async ({ text, caret, upTo }) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const doc = view.state.doc.toString();
      const from = doc.indexOf(text);
      const to = upTo ? doc.indexOf(upTo, from) + upTo.length : from + text.length;
      view.dispatch({ selection: caret ? { anchor: from + 2 } : { anchor: from, head: to } });
      view.focus();
    },
    { text, caret, upTo },
  );

/** Closes the dialog and waits until the focus is back in the text. @param {import("playwright").Page} page */
async function closeDialog(page) {
  await page.click("#apparatus-close");
  await page.waitForFunction(() => !!document.activeElement?.closest("#editor"));
}

/** Opens the dialog and returns the type of each listed entry, as its heading shows it. @param {import("playwright").Page} page */
async function listed(page) {
  await page.click("#apparatus-button");
  await page.waitForSelector("#apparatus-dialog[open]");
  return page.locator("#apparatus-list article strong").allTextContents();
}

test("TC-EDT-19 the comments of a book stand in its apparatus file: listed for a word, created across both files in one undo step, also crossing another, edited by difference, deleted with their anchors and saved", { timeout: 120000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: folder });
  const { page } = app;
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => !document.getElementById("file-switch")?.hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.equal(await page.locator("#apparatus-button").textContent(), "Kommentare");
    // A type outside the list is a finding of the apparatus; the pointer that names nothing is said once, by the check of the files.
    await page.waitForFunction(() => /unknown_type/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    const shown = await page.locator("#xml-status").textContent();
    assert.match(shown ?? "", /#start_9/);
    assert.doesNotMatch(shown ?? "", /keinen <anchor>/, "a pointer that names nothing is not reported twice");

    // Nested comments over one word: the sentence and the comment inside the word, the type outside the list with its value.
    await select(page, "zweimal", { caret: true });
    assert.deepEqual(await listed(page), ["Verständnis", "unknown_type"]);
    assert.match((await page.locator("#apparatus-list").textContent()) ?? "", /Der ganze Satz\..*Im Wort\./s);
    await closeDialog(page);
    // A comment that another entry shares through @sameAs shows its notes and offers no edit of them.
    await select(page, "großen");
    assert.deepEqual(await listed(page), ["Verständnis", "Edition", "Übersetzung"], "the entry that only names the shared one follows it");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "apparatus-title", "the heading takes the focus on opening");
    const shared = page.locator("#apparatus-list article").nth(1);
    assert.match((await shared.textContent()) ?? "", /Das Zeichen heißt "Initiale"\..*1 weiterer Eintrag/s);
    assert.equal(await shared.locator("button", { hasText: "bearbeiten" }).count(), 0);
    await closeDialog(page);

    // A change of the text while the dialog is open refuses the new comment, so nothing is written at a place read before.
    await select(page, "Danach folgt");
    await listed(page);
    await page.selectOption("#apparatus-fields select", "textual");
    await page.locator("#apparatus-fields textarea").nth(0).fill("Zu spät.");
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      view.dispatch({ changes: { from: view.state.doc.length, insert: " " } });
    });
    await page.click("#apparatus-apply");
    assert.match((await page.locator("#apparatus-status").textContent()) ?? "", /geändert/);
    await closeDialog(page);
    await page.keyboard.press("Control+z");
    assert.deepEqual(await texts(page), { doc: BOOK, app: APP }, "the refused comment wrote nothing");

    // A new comment on a passage without one, written into both files as one undo step.
    await select(page, "Danach folgt");
    assert.deepEqual(await listed(page), []);
    assert.equal(await page.locator("#apparatus-list").textContent(), "Kein Eintrag umfasst diese Stelle.");
    await page.click("#apparatus-apply");
    assert.match((await page.locator("#apparatus-status").textContent()) ?? "", /Typ/, "a type from the list is required");
    await page.selectOption("#apparatus-fields select", "textual");
    await page.locator("#apparatus-fields textarea").nth(0).fill("Ein neuer & kurzer Kommentar.");
    await page.click("#apparatus-apply");
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    let now = await texts(page);
    const key = /start_([0-9a-f-]{36})/.exec(now.doc)?.[1];
    assert.ok(key, "the new anchors carry a random key");
    assert.equal(now.doc, BOOK.replace("Danach folgt", `<anchor xml:id="start_${key}"></anchor>Danach folgt<anchor xml:id="end_${key}"></anchor>`));
    assert.equal(
      now.app,
      APP.replace(
        "An entry without its start.</note>\n      </app>",
        `An entry without its start.</note>\n      </app>\n      <app from="#start_${key}" to="#end_${key}" type="textual">\n        <note xml:lang="de">Ein neuer &amp; kurzer Kommentar.</note>\n        <note xml:lang="en"></note>\n      </app>`,
      ),
    );
    await page.keyboard.press("Control+z");
    now = await texts(page);
    assert.deepEqual(now, { doc: BOOK, app: APP }, "one undo takes the anchors and the entry back together");

    // A comment that crosses the sentence comment: from inside it to the next paragraph.
    await select(page, "Prag", { upTo: "Danach" });
    await listed(page);
    await page.selectOption("#apparatus-fields select", "explanatory");
    await page.locator("#apparatus-fields textarea").nth(0).fill("Über die Grenze.");
    await page.click("#apparatus-apply");
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    now = await texts(page);
    // The boundary moves over the start tag of the mark it would cut, as for a passage.
    assert.match(now.doc, /<anchor xml:id="start_[0-9a-f-]{36}"><\/anchor><placeName>Prag<\/placeName>/);
    await select(page, "Prag", { caret: true });
    assert.deepEqual(await listed(page), ["Verständnis", "Verständnis"], "both crossing ranges cover the word inside both");
    await closeDialog(page);
    await page.keyboard.press("Control+z");
    assert.deepEqual(await texts(page), { doc: BOOK, app: APP });

    // The German note of the comment inside the word is edited by its difference, then the comment is deleted.
    await select(page, "zweimal", { caret: true });
    await listed(page);
    const inner = page.locator("#apparatus-list article").nth(1);
    await inner.locator("button", { hasText: "„Deutsch“ bearbeiten" }).click();
    await page.locator("#apparatus-fields textarea").fill("Im Wort, zweimal.");
    await page.click("#apparatus-apply");
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    assert.equal((await texts(page)).app, APP.replace("Im Wort.", "Im Wort, zweimal."));
    // Deleting the shared comment is refused.
    await select(page, "großen");
    await listed(page);
    await page.locator("#apparatus-list article").nth(1).locator("button", { hasText: "Eintrag löschen" }).click();
    assert.match((await page.locator("#apparatus-status").textContent()) ?? "", /@sameAs/);
    await closeDialog(page);
    await select(page, "zweimal", { caret: true });
    await listed(page);
    await page.locator("#apparatus-list article").nth(1).locator("button", { hasText: "Eintrag löschen" }).click();
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    const book = BOOK.replace('<anchor xml:id="start_3"></anchor>', "").replace('<anchor xml:id="end_3"></anchor>', "");
    const apparatus = APP.replace('\n      <app from="#start_3" to="#end_3" type="unknown_type">\n        <note xml:lang="de">Im Wort.</note>\n        <note xml:lang="en"></note>\n      </app>', "");
    assert.notEqual(apparatus, APP);
    assert.deepEqual(await texts(page), { doc: book, app: apparatus });
    // Undo takes the deletion back in both files, then the edit of the note in the apparatus file, each as one step, and redo writes both again.
    const edited = APP.replace("Im Wort.", "Im Wort, zweimal.");
    await page.keyboard.press("Control+z");
    assert.deepEqual(await texts(page), { doc: BOOK, app: edited });
    await page.keyboard.press("Control+z");
    assert.deepEqual(await texts(page), { doc: BOOK, app: APP });
    await page.keyboard.press("Control+y");
    assert.deepEqual(await texts(page), { doc: BOOK, app: edited });
    await page.keyboard.press("Control+y");
    assert.deepEqual(await texts(page), { doc: book, app: apparatus });

    await save(page, /Gespeichert/, { state: false });
    const writes = await page.evaluate(() => /** @type {any} */ (window).__writes);
    assert.deepEqual(writes, [{ name: "kodex-kommentar.app.xml", text: apparatus }, { name: "kodex-kommentar.xml", text: book }]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-19 critical notes in one file point with @target and @targetEnd: a note is listed for its words and created in the text view as one edit of the file, and an edition without the slot shows no button", { timeout: 60000 }, async () => {
  const server = await startServer(NOTES);
  const app = await openEditor(browser, server.origin, { bytes: CRITICAL, name: "notes.tei.xml", expected: [] });
  const { page } = app;
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("notes.tei.xml"));
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Well-formed", null, { timeout: 15000 });
    assert.equal(await page.locator("#apparatus-button").textContent(), "Notes");
    await page.click("#view-text");
    await select(page, "first reading");
    assert.deepEqual(await listed(page), ["Textual"]);
    assert.match((await page.locator("#apparatus-list").textContent()) ?? "", /Witness B reads “first lesson”\./);
    await closeDialog(page);
    await select(page, "copyist");
    await listed(page);
    await page.selectOption("#apparatus-fields select", "explanatory");
    await page.locator("#apparatus-fields textarea").fill("A trained hand.");
    await page.click("#apparatus-apply");
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    const text = await app.text();
    const key = /n([0-9a-f-]{36})-s/.exec(text ?? "")?.[1];
    assert.ok(key);
    const source = CRITICAL.toString("utf8");
    assert.equal(
      text,
      source
        .replace("copyist", `<anchor xml:id="n${key}-s"/>copyist<anchor xml:id="n${key}-e"/>`)
        .replace("above the line.</note>", `above the line.</note>\n          <note target="#n${key}-s" targetEnd="#n${key}-e" type="explanatory">A trained hand.</note>`),
    );
    // The document with its new note is valid against TEI All.
    await page.click("#check-button");
    await page.waitForFunction(() => /^Valid against TEI All/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 60000 });
  } finally {
    await app.close();
    await server.close();
  }
  const szd = await startServer();
  const other = await openEditor(browser, szd.origin);
  try {
    assert.equal(await other.page.locator("#apparatus-button").isHidden(), true);
  } finally {
    await other.close();
    await szd.close();
  }
});

test("TC-EDT-19 a new note in a document with CRLF line ends is saved with CRLF, the rest of the file byte for byte", { timeout: 60000 }, async () => {
  const crlf = Buffer.from(CRITICAL.toString("utf8").replace(/\r?\n/g, "\r\n"), "utf8");
  const server = await startServer(NOTES);
  const app = await openEditor(browser, server.origin, { bytes: crlf, name: "notes.tei.xml", expected: [] });
  const { page } = app;
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Well-formed", null, { timeout: 15000 });
    await page.click("#view-text");
    await select(page, "copyist");
    await listed(page);
    await page.selectOption("#apparatus-fields select", "explanatory");
    await page.locator("#apparatus-fields textarea").fill("A trained hand.");
    await page.click("#apparatus-apply");
    await page.waitForSelector("#apparatus-dialog:not([open])", { state: "attached" });
    const key = /n([0-9a-f-]{36})-s/.exec((await app.text()) ?? "")?.[1];
    assert.ok(key);
    await save(page, /Saved/, { state: false });
    const expected = crlf
      .toString("utf8")
      .replace("copyist", `<anchor xml:id="n${key}-s"/>copyist<anchor xml:id="n${key}-e"/>`)
      .replace("above the line.</note>", `above the line.</note>\r\n          <note target="#n${key}-s" targetEnd="#n${key}-e" type="explanatory">A trained hand.</note>`);
    const writes = await app.writes();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].toString("utf8"), expected);
  } finally {
    await app.close();
    await server.close();
  }
});
