// TC-EDT-19 a stand-off apparatus in the browser. The trial edition under
// test/editions/codex keeps the comments of a book in its apparatus file, a
// companion: the field beside the text shows the comments that cover a word,
// nested and shared ones among them, reports a type outside the list and leaves a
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

/** Shows the field for comments and returns the kind of each comment at the selection, once it stands as many times as `count`. @param {import("playwright").Page} page @param {number} count */
async function listed(page, count) {
  await page.click("#column-comments");
  await page.waitForFunction((n) => document.querySelectorAll(".comment-here .comment-card").length === n, count);
  return page.locator(".comment-here .comment-card strong").allTextContents();
}

/** Writes a comment on the selection in the field. @param {import("playwright").Page} page @param {string} type @param {string} text */
async function write(page, type, text) {
  await page.click("#apparatus-button");
  await page.selectOption("#comment-form-type", type);
  await page.fill("#comment-text-0", text);
  await page.click("#comment-enter");
  await page.waitForSelector(".comment-form", { state: "hidden" });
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
    const size = page.viewportSize();
    await page.setViewportSize({ width: 360, height: 740 });
    assert.ok(await page.isVisible("#apparatus-label"));
    await page.setViewportSize(size);
    // A type outside the list is a finding of the apparatus; the pointer that names nothing is said once, by the check of the files.
    await page.waitForFunction(() => /unknown_type/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    const shown = await page.locator("#xml-status").textContent();
    assert.match(shown ?? "", /#start_9/);
    assert.doesNotMatch(shown ?? "", /keinen <anchor>/, "a pointer that names nothing is not reported twice");

    // Nested comments over one word: the sentence and the comment inside the word, the type outside the list with its value.
    await select(page, "zweimal", { caret: true });
    assert.deepEqual(await listed(page, 2), ["Verständnis", "unknown_type"]);
    assert.match((await page.locator(".comment-here").textContent()) ?? "", /Der ganze Satz\..*Im Wort\./s);
    // A comment that another entry shares through @sameAs shows its notes and offers no edit of them.
    await select(page, "großen");
    assert.deepEqual(await listed(page, 3), ["Verständnis", "Edition", "Übersetzung"], "the entry that only names the shared one follows it");
    const shared = page.locator(".comment-here .comment-card").nth(1);
    assert.match((await shared.textContent()) ?? "", /Das Zeichen heißt "Initiale"\..*mehreren Stellen/s);
    assert.equal(await shared.locator("button", { hasText: "Ändern" }).count(), 0);

    // A new comment on a passage without one, written into both files as one undo step.
    await select(page, "Danach folgt");
    assert.deepEqual(await listed(page, 0), []);
    await page.click("#apparatus-button");
    await page.click("#comment-enter");
    assert.match((await page.locator("#comment-form-status").textContent()) ?? "", /Art/, "a kind from the list is required");
    await page.selectOption("#comment-form-type", "textual");
    await page.fill("#comment-text-0", "Ein neuer & kurzer Kommentar.");
    // The text changes before the passage while the comment is written, and the comment still goes to its words.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      view.dispatch({ changes: { from: view.state.doc.toString().indexOf("Zeile mit"), insert: "x" } });
    });
    await page.focus("#editor .cm-content");
    await page.keyboard.press("Control+z");
    await page.click("#comment-enter");
    await page.waitForSelector(".comment-form", { state: "hidden" });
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
    await write(page, "explanatory", "Über die Grenze.");
    now = await texts(page);
    // The boundary moves over the start tag of the mark it would cut, as for a passage.
    assert.match(now.doc, /<anchor xml:id="start_[0-9a-f-]{36}"><\/anchor><placeName>Prag<\/placeName>/);
    await select(page, "Prag", { caret: true });
    assert.deepEqual(await listed(page, 2), ["Verständnis", "Verständnis"], "both crossing ranges cover the word inside both");
    await page.focus("#editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.deepEqual(await texts(page), { doc: BOOK, app: APP });

    // The German note of the comment inside the word is edited by its difference, then the comment is deleted.
    await select(page, "zweimal", { caret: true });
    await listed(page, 2);
    const inner = page.locator(".comment-here .comment-card").nth(1);
    await inner.locator("button", { hasText: "Ändern" }).click();
    await page.fill("#comment-text-0", "Im Wort, zweimal.");
    await page.click("#comment-enter");
    await page.waitForSelector(".comment-form", { state: "hidden" });
    assert.equal((await texts(page)).app, APP.replace("Im Wort.", "Im Wort, zweimal."));
    // Deleting the shared comment is refused.
    await select(page, "großen");
    await listed(page, 3);
    // The check of the edit before may answer right after the refusal and put its findings there.
    const refused = page.waitForFunction(() => /@sameAs/.test(document.getElementById("xml-status")?.textContent ?? ""));
    await page.locator(".comment-here .comment-card").nth(1).locator("button", { hasText: "Löschen" }).click();
    await refused;
    await select(page, "zweimal", { caret: true });
    await listed(page, 2);
    await page.locator(".comment-here .comment-card").nth(1).locator("button", { hasText: "Löschen" }).click();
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
    assert.deepEqual(await listed(page, 1), ["Textual"]);
    assert.match((await page.locator(".comment-here").textContent()) ?? "", /Witness B reads “first lesson”\./);
    await select(page, "copyist");
    await write(page, "explanatory", "A trained hand.");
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
    await write(page, "explanatory", "A trained hand.");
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

/** The edition of the notes with a second text it wants and elements that no anchor may stand in. */
const WANTS = (await readFile(join(NOTES, "edition", "edition.js"), "utf8")).replace(
  'texts: [{ label: "Note", required: true }],',
  `outside: ["hi"],
    texts: [{ label: "Note", element: "p", attribute: "xml:lang", value: "la", required: true }, { label: "Translation", element: "p", attribute: "xml:lang", value: "en", wanted: true }],`,
);

test("TC-EDT-19 a note without a text the edition wants is an open place, which F8 opens for writing; the anchors of a new note stand outside a named element", { timeout: 60000 }, async () => {
  const text = CRITICAL.toString("utf8")
    .replace(/(<note [^>]*>)(.*?)<\/note>/g, '$1<p xml:lang="la">$2</p></note>')
    .replace("one above it", '<hi>one above</hi> it');
  const server = await startServer(NOTES);
  const app = await openEditor(browser, server.origin, {
    bytes: Buffer.from(text, "utf8"), name: "notes.tei.xml", expected: [],
    prepare: async (context) => {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: WANTS }));
    },
  });
  const { page } = app;
  const count = (/** @type {number} */ n) => page.waitForFunction((want) => Number(/\d+/.exec(document.getElementById("work-label")?.textContent ?? "")?.[0] ?? 0) === want, n, { timeout: 10000 });
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Well-formed", null, { timeout: 15000 });
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    await count(2);
    await select(page, "copyist", { caret: true });
    // F8 opens the first note at the text it lacks, and again the second while the first stays unwritten.
    await page.keyboard.press("F8");
    await page.waitForFunction(() => document.activeElement?.id === "comment-text-1");
    assert.match(await page.inputValue("#comment-text-0"), /first lesson/);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".comment-form", { state: "hidden" });
    await page.waitForFunction(() => !!document.activeElement?.closest("#editor"));
    const card = page.locator(".comment-here .comment-card");
    assert.match((await card.textContent()) ?? "", /first lesson[\s\S]*Translation: still missing/);
    // The list says it of both. It fills its rows once the browser reports them in view, which can be after the card is drawn.
    await page.waitForFunction(() => document.querySelectorAll(".comment-list .comment-missing").length === 2);
    // An entered comment without a text is no note left open.
    assert.equal(await page.locator(".comment-list [data-note]").count(), 0);
    await page.keyboard.press("F8");
    await page.waitForFunction(() => /An addition above/.test(/** @type {HTMLTextAreaElement | null} */ (document.getElementById("comment-text-0"))?.value ?? ""));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "comment-text-1");
    await page.keyboard.press("Escape");
    // The card opens the same text.
    await card.getByRole("button", { name: "Translation" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "comment-text-1");
    await page.keyboard.type("Added later.");
    await page.click("#comment-enter");
    await page.waitForSelector(".comment-form", { state: "hidden" });
    await count(1);
    assert.equal(await app.text(), text.replace('An addition above the line.</p>', 'An addition above the line.</p><p xml:lang="en">Added later.</p>'));
    await select(page, "above");
    await write(page, "textual", "Supra.");
    assert.match((await app.text()) ?? "", /<anchor xml:id="n[0-9a-f-]{36}-s"\/><hi>one above<\/hi><anchor xml:id="n[0-9a-f-]{36}-e"\/> it/);
    await count(2);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
