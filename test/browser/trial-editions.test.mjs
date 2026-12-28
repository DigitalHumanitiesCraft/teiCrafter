// Cases from two trial editions that agents uninvolved in the core built from
// the guide: a table row typed in full in the XML view, the page buttons above
// the image, the marks of elements without a style of their own, the field
// tooltips of the mark card, the reload of a facsimile that failed, and the
// keys of undo and redo. The documents are made up for the cases.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, openLetter, startServer } from "./harness.mjs";

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** The edition that fills nothing but its name, so that every element that is no structure is a mark. @type {Awaited<ReturnType<typeof startServer>>} */
let bare;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer();
  bare = await startServer(join(import.meta.dirname, "..", "editions", "images"));
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await bare?.close();
  await server?.close();
});

/** The text and the caret of the editor, the caret as an offset of the text as saving writes it. @param {import("playwright").Page} page */
const textAndCaret = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return { text: /** @type {string} */ (state.sliceDoc()), caret: /** @type {number} */ (state.sliceDoc(0, state.selection.main.head).length) };
  });

/** Puts the caret at the end of the first line that holds `text`. @param {import("playwright").Page} page @param {string} text */
async function caretAtEnd(page, text) {
  await page.evaluate(async (needle) => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    const line = view.state.doc.lineAt(view.state.doc.toString().indexOf(needle));
    view.dispatch({ selection: { anchor: line.to } });
    view.focus();
  }, text);
}

test("an end tag typed by hand directly before the one the editor added steps over it, so a row typed in full stays well-formed", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await caretAtEnd(page, "Liebe Frau Meingast!");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    const start = await textAndCaret(page);
    // Character by character, as a person types; a string sent at once counts as pasted.
    const row = '<row><cell role="label">1 Stove</cell><cell role="amount">12 50</cell></row>';
    await page.keyboard.type(row, { delay: 5 });
    const now = await textAndCaret(page);
    assert.equal(now.text, start.text.slice(0, start.caret) + row + start.text.slice(start.caret));
    assert.equal(now.caret, start.caret + row.length, "the caret stands behind the row");
    // A different end tag typed before a completed one is written as typed.
    await page.keyboard.type("<p><hi>x</p>", { delay: 5 });
    const other = await textAndCaret(page);
    assert.equal(other.text.slice(now.caret, other.caret + 9), "<p><hi>x</p></hi></p>");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** A made-up account book of three long pages, each with its image, and marks of elements without a look of their own. */
const bookPage = (/** @type {number} */ n) =>
  `      <pb n="${n}" facs="#f${n}"/>\n${Array.from({ length: 40 }, (_, i) => `      <p>Seite ${n} Zeile ${i + 1}: 1 Stove 12 50</p>\n`).join("")}`;
const BOOK = Buffer.from(
  `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Kassabuch, erfunden für die Tests</title></titleStmt>
      <publicationStmt><p>Testdaten.</p></publicationStmt>
      <sourceDesc><p>Erfunden.</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <facsimile>
    <surface xml:id="f1"><graphic url="bilder/s1.jpg"/></surface>
    <surface xml:id="f2"><graphic url="bilder/s2.jpg"/></surface>
    <surface xml:id="f3"><graphic url="bilder/s3.jpg"/></surface>
  </facsimile>
  <text>
    <body>
      <p>To <rs type="person">Crane</rs> for <measure type="currency" quantity="12.50">12 50</measure> and <seg type="note">paid</seg>, <persName ref="#SZDPER.2188">Reichner</persName></p>
${[1, 2, 3].map(bookPage).join("")}    </body>
  </text>
</TEI>
`,
  "utf8",
);
const openBook = () => openLetter(browser, bare.origin, { bytes: BOOK, name: "kassabuch.tei.xml", expected: [] });

/** The page the label above the image names, as „Seite 2 von 3“. @param {import("playwright").Page} page */
const pageLabel = (page) => page.textContent("#page-label .page-long");

test("the buttons above the image move the text to the page break of that page, the image stays on it, and the focus stays on the button", async () => {
  const app = await openBook();
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview .tv-page");
    assert.equal(await pageLabel(page), "Seite 1 von 3");
    for (const [button, n] of /** @type {[string, number][]} */ ([["#page-next", 2], ["#page-next", 3], ["#page-prev", 2]])) {
      await page.click(button);
      // Long enough for the scroll and the frame in which the image would follow the text back.
      await page.waitForTimeout(400);
      assert.equal(await pageLabel(page), `Seite ${n} von 3`, `the image left page ${n}`);
      const at = await page.evaluate(async () => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
        const head = view.state.selection.main.head;
        const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 1).from;
        return { before: view.state.sliceDoc(0, head), top: view.state.sliceDoc(top, view.state.doc.lineAt(head).to), focus: document.activeElement?.id };
      });
      assert.equal(at.before.match(/<pb /g)?.length, n, "the caret stands behind the page break of the page");
      assert.match(at.before, new RegExp(`<pb n="${n}" facs="#f${n}"/>\\s*(<[^>]*>\\s*)*$`), "only markup stands between the page break and the caret");
      if (n < 3) assert.ok(at.top.includes(`<pb n="${n}"`), `the page break does not stand at the top of the text: ${at.top.slice(0, 80)}`);
      // At the last page the button that led there is off, and the other one has the focus.
      assert.equal(at.focus, n === 3 ? "page-prev" : button.slice(1));
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the start page says how saving goes in a browser with and without writing to files", async () => {
  for (const picker of [true, false]) {
    const app = await openEditor(browser, server.origin, { picker, expected: [] });
    try {
      const { page } = app;
      await page.waitForSelector("#start:not([hidden])");
      const shown = await page.locator("[id^=start-save]:visible").allTextContents();
      assert.equal(shown.length, 1, shown.join(" | "));
      if (picker) assert.match(shown[0], /fragt der Browser beim ersten Speichern, wohin es geschrieben wird/);
      else assert.match(shown[0], /übergibt er das Dokument als Download, der die Datei in deiner Arbeitskopie nicht ersetzt/);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("a mark of an element without a look of its own is drawn quietly in both schemes, apart from open work, and structure stays unmarked", async () => {
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    const app = await openBook();
    try {
      const { page } = app;
      await page.emulateMedia({ colorScheme });
      await page.click("#view-text");
      await page.waitForSelector(".cm-textview .tv-el-measure");
      const looks = await page.evaluate(() => {
        const look = (/** @type {string} */ sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const s = getComputedStyle(el);
          return { line: s.textDecorationLine, style: s.textDecorationStyle, color: s.textDecorationColor, thickness: s.textDecorationThickness };
        };
        // A probe beside the content, where the theme reaches it and the editor does not read it.
        const probes = ["tv-open", "tv-mark tv-el-del tv-unlinked", "tv-mark tv-el-unclear tv-unlinked", "tv-mark tv-el-persName tv-unlinked"].map((className) => Object.assign(document.createElement("span"), { className }));
        document.querySelector(".cm-editor")?.append(...probes);
        const open = look(".cm-editor > .tv-open");
        const unlinked = ["del", "unclear", "persName"].map((name) => look(`.cm-editor > .tv-el-${name}.tv-unlinked`));
        for (const probe of probes) probe.remove();
        return { measure: look(".tv-el-measure"), rs: look(".tv-el-rs"), seg: look(".tv-el-seg"), person: look(".tv-el-persName"), open, unlinked, structure: document.querySelectorAll(".tv-mark.tv-el-p, .tv-mark.tv-el-body, .tv-mark.tv-el-pb").length };
      });
      for (const name of /** @type {const} */ (["measure", "rs", "seg"])) {
        const l = /** @type {any} */ (looks[name]);
        assert.equal(l.line, "underline", `${colorScheme} ${name}`);
        assert.equal(l.style, "dotted", `${colorScheme} ${name}`);
        assert.equal(l.thickness, "1px", `${colorScheme} ${name}`);
        assert.notEqual(l.color, looks.open?.color, `${colorScheme} ${name} has the colour of open work`);
      }
      assert.equal(looks.person?.style, "solid", `${colorScheme}: a person keeps its own line`);
      assert.equal(looks.person?.thickness, "2px");
      // A mark still to be linked is wavy in the colour of its kind, a deletion and an unclear passage too.
      const [del, unclear, person] = /** @type {any[]} */ (looks.unlinked);
      assert.deepEqual([del.line, unclear.line, person.line], ["line-through", "underline", "underline"], colorScheme);
      for (const l of [del, unclear, person]) assert.deepEqual([l.style, l.thickness], ["wavy", "1px"], `${colorScheme} ${JSON.stringify(l)}`);
      assert.equal(person.color, looks.person?.color, `${colorScheme}: a person not yet linked keeps the colour of persons`);
      assert.equal(looks.structure, 0);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

/** A picture of one pixel, as the answer of an image address. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/**
 * Loads a facsimile address of the test server whose requests `answer` decides, the first counted 1.
 * @param {import("playwright").Page} page @param {(n: number) => "fail" | "image"} answer
 */
async function loadFacsimile(page, answer) {
  const address = `${new URL(page.url()).origin}/probe/facsimile`;
  let calls = 0;
  await page.route(address, (route) => (answer(++calls) === "fail" ? route.abort() : route.fulfill({ contentType: "image/png", body: PIXEL, headers: { "access-control-allow-origin": "*" } })));
  // Read and clicked in one step, since the field may open on its own in between and a click would close it.
  await page.evaluate(() => {
    const toggle = /** @type {HTMLElement} */ (document.getElementById("source-toggle"));
    if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
  });
  await page.fill("#iiif-url", address);
  await page.click("#iiif-form button[type='submit']");
  return () => calls;
}

const facsStatus = (/** @type {import("playwright").Page} */ page) => page.textContent("#iiif-status");

test("a facsimile whose address does not answer is tried once more by itself and then named in plain words with the button „Laden“", { timeout: 60000 }, async () => {
  const app = await openBook();
  try {
    const { page } = app;
    const calls = await loadFacsimile(page, () => "fail");
    await page.waitForFunction(() => /zweiter Versuch/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 5000 });
    await page.waitForFunction(() => /im zweiten Versuch nicht/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 8000 });
    const message = /** @type {string} */ (await facsStatus(page));
    assert.match(message, /„Laden“/);
    assert.doesNotMatch(message, /CORS/);
    await page.waitForTimeout(2000);
    assert.equal(calls(), 2, "the address was asked more than twice");
    // A second attempt that answers shows the image and says nothing.
    const later = await loadFacsimile(page, (n) => (n === 1 ? "fail" : "image"));
    await page.waitForFunction(() => document.getElementById("page-label")?.textContent?.includes("Seite 1 von 1"), null, { timeout: 8000 });
    await page.waitForFunction(() => document.getElementById("iiif-status")?.textContent === "", null, { timeout: 8000 });
    assert.ok(later() >= 3, `the image was not asked for after the manifest: ${later()}`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a first image that does not open is opened once more by itself before the message", { timeout: 60000 }, async () => {
  const app = await openBook();
  try {
    const { page } = app;
    // 1 resolves the address as an image, 2 is the viewer's image, which fails once, 3 its further attempt.
    const calls = await loadFacsimile(page, (n) => (n === 2 ? "fail" : "image"));
    await page.waitForFunction(() => document.querySelector("#viewer canvas") && !("blank" in /** @type {HTMLElement} */ (document.getElementById("viewer")).dataset), null, { timeout: 10000 });
    await page.waitForFunction(() => document.getElementById("iiif-status")?.textContent === "", null, { timeout: 8000 });
    assert.equal(calls(), 3);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the description of a field in the mark dialog never stands over another field while one is typed in, and is shown on demand at its caption", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf("4.Januar 1935");
      view.dispatch({ selection: { anchor: at, head: at + "4.Januar 1935".length } });
      view.focus();
    });
    await page.keyboard.press("Control+.");
    await page.click("#actions [data-action='date']");
    await page.waitForSelector("#mark-dialog[open]");
    const input = page.locator("#mark-when");
    const noTip = async (/** @type {string} */ when) => {
      await page.waitForTimeout(700);
      assert.equal(await page.locator("#tooltip:popover-open").count(), 0, `a tooltip stands over the dialog ${when}`);
    };
    // The pointer rests on the label of the field typed in, as it does after a click into it.
    await input.click();
    await page.keyboard.press("End");
    await page.keyboard.type("4", { delay: 20 });
    await page.locator("label:has(#mark-when)").hover({ position: { x: 4, y: 6 } });
    await noTip("while the pointer rests on the label of the field typed in");
    // The keyboard reaches the description at the caption and leaves it on the way back into the field.
    await input.click();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "@when");
    await page.waitForSelector("#tooltip:popover-open", { timeout: 2000 });
    assert.match(await page.locator("#tooltip").innerText(), /date or time/);
    await page.keyboard.press("Tab");
    await page.keyboard.type("4", { delay: 20 });
    await noTip("while the field reached by the keyboard is typed in");
    // The pointer on the caption shows it too.
    await page.locator("label:has(#mark-when) code").hover();
    await page.waitForSelector("#tooltip:popover-open", { timeout: 2000 });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Ctrl+Shift+Z repeats as Ctrl+Y does, and closing the changes view gives the focus back to the text", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const original = await app.text();
    await caretAtEnd(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" x");
    const typed = await app.text();
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), original);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await app.text(), typed, "Ctrl+Shift+Z did not repeat");
    await page.click("#diff-button");
    await page.waitForSelector("#diff-panel:popover-open");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#diff-panel:popover-open", { state: "detached" });
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), "the focus did not return to the text");
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), original, "undo did not reach the text after the changes view");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
