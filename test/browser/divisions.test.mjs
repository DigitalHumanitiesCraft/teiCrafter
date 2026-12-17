// The working state kept per division (slot `acceptance`) on the trial
// edition under test/editions/books: accepting a book file adds a change that
// names its book and leaves revisionDesc/@status alone, the file opens again
// as accepted, and a save after an edit adds a change that withdraws the
// book. With the options that continue the records of an earlier editor the
// withdrawal names the editor and carries a fixed note, and the codex that
// records one book as accepted says so where it withdraws it or cannot. The
// edition under test/editions/images, which leaves the slot out, accepts the
// same file in revisionDesc/@status.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { docState, launch, openLetter, save, startServer } from "./harness.mjs";
import { validate } from "./scenario.mjs";

const BOOKS = join(import.meta.dirname, "..", "editions", "books");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");
const BOOK = await readFile(join(BOOKS, "data", "anfaenge.xml"));
const CODEX = await readFile(join(BOOKS, "data", "kodex.xml"), "utf8");
const EDITION = await readFile(join(BOOKS, "edition", "edition.js"), "utf8");

/**
 * Answers the edition of the books with the options of an earlier editor and
 * a record of pseudonymous editors, under the storage key whose code the
 * harness sets.
 * @param {import("playwright").BrowserContext} context
 */
const earlierEditor = (context) =>
  context.route("**/edition/edition.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: EDITION.replace('storageKey: "teicrafter-books"', 'storageKey: "teicrafter-szd"').replace(
        'acceptance: { divisions: "div" },',
        `acceptance: { divisions: "div", inside: "body", read: "first", withdraw: "recorded", withdrawalNote: "Abnahme zurückgenommen im Testeditor.", withdrawalWho: true },
  editorRecord: {
    id: (code) => \`editor-\${code}\`,
    xml: (code) => \`<respStmt xml:id="editor-\${code}"><resp>Bearbeitet unter einem Pseudonym</resp><name>\${code}</name></respStmt>\`,
    note: "Bearbeitet im Testeditor.",
  },`,
      ),
    }),
  );

/** Replaces a passage of the open text as typing would. @param {import("playwright").Page} page @param {string} after @param {string} insert */
const type = (page, after, insert) =>
  page.evaluate(
    async ([after, insert]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.sliceDoc().indexOf(after) + after.length;
      view.dispatch({ changes: { from: at, insert }, userEvent: "input.type" });
    },
    [after, insert],
  );

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/** Validates, accepts and waits for the accepted state. @param {import("playwright").Page} page */
async function accept(page) {
  assert.equal(await validate(page), "TEI-konform");
  await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Bereit zur Abnahme");
  await page.click("#accept");
  await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Abgenommen" && !/^Nicht abgenommen/.test(document.getElementById("xml-status")?.innerText ?? ""));
}

test("a book file is accepted per book and withdrawn per book after an edit", async () => {
  const server = await startServer(BOOKS);
  const app = await openLetter(browser, server.origin, { bytes: BOOK, name: "anfaenge.xml", expected: [] });
  try {
    const { page, errors } = app;
    await accept(page);
    await save(page, /^Gespeichert in/);
    const accepted = (await app.writes()).at(-1)?.toString("utf8") ?? "";
    assert.match(accepted, /<revisionDesc>\n\s*<change when="\d{4}-\d{2}-\d{2}" status="approved" target="#b_anf">[^<]+<\/change>\n\s*<\/revisionDesc>/);
    assert.doesNotMatch(accepted, /<revisionDesc status=/, "revisionDesc/@status is not written");
    // The file read back opens as accepted.
    const confirmation = await page.locator("#xml-status").innerText();
    await page.click("#docs-button");
    await page.click("#tei-open");
    await page.waitForFunction((before) => document.getElementById("xml-status")?.innerText !== before && document.getElementById("wf-label")?.textContent !== "Prüfe …", confirmation);
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "Abgenommen");
    // An edit and a save withdraw the book.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.sliceDoc().indexOf("nichts weiter.") + "nichts weiter.".length;
      view.dispatch({ changes: { from: at, insert: " Neu." }, userEvent: "input.type" });
    });
    await page.waitForFunction(() => document.getElementById("doc-state-detail")?.textContent === "seither geändert");
    assert.deepEqual(await docState(page), ["Abgenommen", "seither geändert"]);
    await save(page, /^Gespeichert in/);
    const withdrawn = (await app.writes()).at(-1)?.toString("utf8") ?? "";
    assert.match(withdrawn, /<change when="\d{4}-\d{2}-\d{2}" status="draft" target="#b_anf">Abnahme zurückgenommen, weil der Text danach geändert wurde\.<\/change>/);
    assert.match(await page.locator("#xml-status").innerText(), /Die Abnahme wurde zurückgenommen/);
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "In Bearbeitung");
    assert.deepEqual(errors, []);
    assert.deepEqual(app.unexpected(), []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("with the options of an earlier editor a withdrawal names the editor and carries its note", async () => {
  const server = await startServer(BOOKS);
  const app = await openLetter(browser, server.origin, { bytes: BOOK, name: "anfaenge.xml", expected: [], code: "E01", prepare: earlierEditor });
  try {
    const { page, errors } = app;
    await accept(page);
    await save(page, /^Gespeichert in/);
    assert.match((await app.writes()).at(-1)?.toString("utf8") ?? "", /<change when="\d{4}-\d{2}-\d{2}" status="approved" who="#editor-E01" target="#b_anf">/);
    await type(page, "nichts weiter.", " Neu.");
    await page.waitForFunction(() => document.getElementById("doc-state-detail")?.textContent === "seither geändert");
    await save(page, /^Gespeichert in/);
    const withdrawn = (await app.writes()).at(-1)?.toString("utf8") ?? "";
    assert.match(withdrawn, /<change when="\d{4}-\d{2}-\d{2}" status="draft" who="#editor-E01" target="#b_anf">Abnahme zurückgenommen im Testeditor\.<\/change>/);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("a codex that records one book as accepted names the books where it withdraws them or cannot", async () => {
  const server = await startServer(BOOKS);
  const partly = CODEX.replace("  </teiHeader>", '    <revisionDesc>\n      <change when="2026-12-01" status="approved" target="#b_anf">Abgenommen.</change>\n    </revisionDesc>\n  </teiHeader>');
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(partly), name: "kodex.xml", expected: [] });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("doc-state-label")?.textContent === "In Bearbeitung");
    await type(page, "sagt nichts weiter.", " Neu.");
    await save(page, /^Gespeichert in/);
    assert.match((await app.writes()).at(-1)?.toString("utf8") ?? "", /<change when="\d{4}-\d{2}-\d{2}" status="draft" target="#b_anf">/);
    assert.match(await page.locator("#xml-status").innerText(), /Die Abnahme wurde zurückgenommen, weil der Text Abschnitte als abgenommen verzeichnete, deren Abnahme nicht in diesem Editor gegeben worden war\./);
  } finally {
    await app.close();
    await server.close();
  }
  // Where the text cannot be read as far as its books, the books recorded as accepted stay so, and the message says it of them.
  const server2 = await startServer(BOOKS);
  const app2 = await openLetter(browser, server2.origin, { bytes: Buffer.from(partly), name: "kodex.xml", expected: [] });
  try {
    const { page } = app2;
    await type(page, "<head>Das Buch der Wege</head>", "\n<<<<<<< HEAD");
    await save(page, /ließ sich nicht zurücknehmen/, { state: false });
    assert.match(await page.locator("#xml-status").innerText(), /Die Abnahme der Abschnitte ließ sich nicht zurücknehmen, obwohl der Text Abschnitte als abgenommen verzeichnete, deren Abnahme nicht in diesem Editor gegeben worden war: Der Text lässt sich ab Zeile \d+ nicht eindeutig lesen\. Sie blieben daher als abgenommen verzeichnet\./);
  } finally {
    await app2.close();
    await server2.close();
  }
});

test("an edition without the slot accepts the same book file in revisionDesc/@status", async () => {
  const server = await startServer(IMAGES);
  const app = await openLetter(browser, server.origin, { bytes: BOOK, name: "anfaenge.xml", expected: [] });
  try {
    const { page, errors } = app;
    await accept(page);
    await save(page, /^Gespeichert in/);
    const accepted = (await app.writes()).at(-1)?.toString("utf8") ?? "";
    assert.match(accepted, /<revisionDesc status="approved">\n\s*<change when="\d{4}-\d{2}-\d{2}" status="approved">[^<]+<\/change>/);
    assert.doesNotMatch(accepted, /target=/);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
