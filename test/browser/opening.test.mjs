// Typing and opening in a real browser (TC-FID-03 to TC-FID-05): what real
// key presses write, which characters the editor shows, and what a file
// dropped on the window does. The documents are files of the working set
// under docs/data, and a drop hands the page a File in a DataTransfer, as
// the browser does for a file dragged from the desktop.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { caretAfter, launch, LETTER, LETTER_MANIFEST, openEditor, openLetter, press, sameWrites, save, saveState, startServer, status } from "./harness.mjs";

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
const LINE = "<lb/>Liebe Frau Meingast!";
const typed = (/** @type {string} */ text, /** @type {string} */ insert) => text.replace(LINE, LINE + insert);
const utf8 = (/** @type {string} */ s) => Buffer.from(s, "utf8");

/** A second public document of the working set, of ASCII characters only, so its UTF-16 bytes are valid UTF-8. */
const OTHER_NAME = "o_szd.1481.tei.xml";
/** The manifest the other letter asks for once it is open. */
const OTHER_MANIFEST = "https://gams.uni-graz.at/o:szd.1481/sdef:IIIF/getManifest";
/** For a case that opens both letters. */
const BOTH_MANIFESTS = { expected: [LETTER_MANIFEST, OTHER_MANIFEST] };
const OTHER = await readFile(fileURLToPath(new URL(`../editions/szd/data/korrespondenzen/${OTHER_NAME}`, import.meta.url)));
assert.ok(OTHER.every((b) => b < 0x80), "the second document is not of ASCII characters only");
/** The second document in UTF-16, little endian, without a byte order mark. */
const OTHER_UTF16 = Buffer.from(OTHER.toString("utf8"), "utf16le");

/** The text and the caret of the editor, the caret as an offset of the text as saving writes it. @param {import("playwright").Page} page */
const textAndCaret = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return { text: /** @type {string} */ (state.sliceDoc()), caret: /** @type {number} */ (state.sliceDoc(0, state.selection.main.head).length) };
  });

/**
 * Types with real keys and asserts that the text gained exactly the typed
 * characters at the caret and nothing else.
 * @param {import("playwright").Page} page @param {string} keys
 */
async function typesExactly(page, keys) {
  const before = await textAndCaret(page);
  await page.keyboard.type(keys);
  const after = await textAndCaret(page);
  assert.equal(after.text, before.text.slice(0, before.caret) + keys + before.text.slice(before.caret), `typing ${JSON.stringify(keys)} wrote something else`);
}

/**
 * Drops files on an element of the page: dragenter, dragover and drop with a
 * DataTransfer that holds them, in the order a browser fires them.
 * @param {import("playwright").Page} page @param {string} selector
 * @param {{ name: string, bytes: Uint8Array, type?: string }[]} files
 */
async function dropFiles(page, selector, files) {
  const dataTransfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    return dt;
  }, files.map((f) => ({ name: f.name, type: f.type ?? "text/xml", b64: Buffer.from(f.bytes).toString("base64") })));
  const box = await page.locator(selector).first().boundingBox();
  const at = { clientX: (box?.x ?? 0) + (box?.width ?? 0) / 2, clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
  for (const type of ["dragenter", "dragover", "drop"]) await page.dispatchEvent(selector, type, { dataTransfer, ...at });
}

/** Waits until the bar names a document, or gives up, so the assertion that follows reports what is shown. @param {import("playwright").Page} page @param {string} name */
const shown = (page, name) => page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), name, { timeout: 3000 }).catch(() => {});

test("TC-FID-04 a start tag typed before text on its line writes exactly its characters, and the file saved holds them", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    // Home stops before the indentation's end, so the caret stands before „<lb/>Liebe …“.
    await app.page.keyboard.press("Home");
    await typesExactly(app.page, "<persName>");
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(ORIGINAL.replace(LINE, `<persName>${LINE}`))]);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** Puts the caret on a new line after the end tag of the paragraph that holds the salutation. @param {import("playwright").Page} page */
async function newLineAfterParagraph(page) {
  await caretAfter(page, "Liebe Frau Meingast!");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
}

test("TC-FID-04 a start tag typed where no text follows gets its end tag, with and without an attribute, and one undo removes only the end tag", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await newLineAfterParagraph(page);
    await page.keyboard.type("<p>");
    let now = await textAndCaret(page);
    assert.equal(now.text.slice(now.caret - 3, now.caret + 4), "<p></p>", "the end tag was not added after the caret");
    await page.keyboard.press("Control+z");
    now = await textAndCaret(page);
    assert.match(now.text.slice(0, now.caret), /<\/p>\n[ ]*<p>$/, "undo did not keep the typed start tag");
    assert.doesNotMatch(now.text.slice(now.caret), /^<\/p>/, "one undo did not remove the end tag");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type('<p n="2">');
    now = await textAndCaret(page);
    assert.equal(now.text.slice(now.caret - 9, now.caret + 4), '<p n="2"></p>');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 enclosing text by hand: a typed „</“ at the end of the line is completed by the end tag of the open element", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.press("Home");
    await typesExactly(page, "<hi>");
    await page.keyboard.press("End");
    await page.keyboard.type("</");
    assert.equal(await app.text(), ORIGINAL.replace(LINE, `<hi>${LINE}</hi>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 an end tag typed key by key after a completed „</“ stands as typed: around existing text, after deleting a completed end tag and after a mistyped one", async () => {
  // Wide enough that no line wraps, since Home and End stop at the row the caret stands in.
  const app = await openLetter(browser, server.origin, { device: { viewport: { width: 1700, height: 800 } } });
  try {
    const { page } = app;
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.press("Home");
    await typesExactly(page, "<hi>");
    await page.keyboard.press("End");
    await page.keyboard.type("</hi>");
    assert.equal(await app.text(), ORIGINAL.replace(LINE, `<hi>${LINE}</hi>`), "around existing text");
    /** Opens <hi> before the text of a line, where nothing is completed, and puts the caret at its end, where a typed „</“ is. @param {string} words */
    const open = async (words) => {
      await caretAfter(page, words);
      await page.keyboard.press("Home");
      await typesExactly(page, "<hi>");
      await page.keyboard.press("End");
      return textAndCaret(page);
    };
    const start = await open("Vor allem erinnere");
    await page.keyboard.type("</");
    const completed = await textAndCaret(page);
    assert.equal(completed.text.slice(start.caret), `</hi>${start.text.slice(start.caret)}`, "the typed „</“ was completed");
    for (let i = start.caret; i < completed.caret; i++) await page.keyboard.press("Backspace");
    await page.keyboard.type("</hi>");
    const again = await textAndCaret(page);
    assert.equal(again.text, start.text.slice(0, start.caret) + "</hi>" + start.text.slice(start.caret), "after deleting a completed end tag");
    const wrong = await open("di Savoia nach");
    await page.keyboard.type("</h>");
    await page.keyboard.type(" </x>");
    const now = await textAndCaret(page);
    assert.equal(now.text, wrong.text.slice(0, wrong.caret) + "</h> </x>" + wrong.text.slice(wrong.caret), "after a mistyped end tag");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 an empty element and a tag inserted as one block get no end tag", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await newLineAfterParagraph(page);
    await typesExactly(page, "<lb/>");
    // A string handed over at once arrives as a paste does, not as typing.
    const before = await textAndCaret(page);
    await page.keyboard.insertText("<p>");
    const after = await textAndCaret(page);
    assert.equal(after.text, before.text.slice(0, before.caret) + "<p>" + before.text.slice(before.caret));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 the text view completes no end tag", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true", null, { timeout: 5000 });
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type("<p>");
    // The text view writes typed markup characters as references, so no tag arises that could be completed.
    assert.equal(await app.text(), typed(ORIGINAL, "&lt;p&gt;"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 typing brackets and quotes completes none of them", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    for (const keys of ["(", "[", "{", '"', "'", '<date when="']) await typesExactly(app.page, keys);
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(typed(ORIGINAL, `([{"'<date when="`))]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 typing the end tag of an element that has one leaves the typed characters and the indentation of its line as they are", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    // A new line holds white space only before the caret, which is where an end tag was reindented.
    await app.page.keyboard.press("Enter");
    await typesExactly(app.page, "</");
    await typesExactly(app.page, "p>");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 Enter while the list of suggestions is open breaks the line and completes no element name", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await typesExactly(app.page, "<pers");
    await app.page.waitForSelector(".cm-tooltip-autocomplete", { timeout: 3000 });
    await app.page.keyboard.press("Enter");
    const text = await app.text();
    assert.match(text, /Liebe Frau Meingast!<pers\n[ ]*\n {6}<\/p>/, "Enter did not break the line after the typed characters");
    // Choosing an entry with the arrow key is a deliberate edit, and it writes the chosen name.
    await app.page.keyboard.press("Control+z");
    await app.page.waitForSelector(".cm-tooltip-autocomplete", { state: "detached", timeout: 3000 }).catch(() => {});
    await app.page.keyboard.type("N");
    await app.page.waitForSelector(".cm-tooltip-autocomplete", { timeout: 3000 });
    // CodeMirror takes no choice within its interactionDelay after the list opens, so that nobody chooses by accident.
    await app.page.waitForTimeout(300);
    await app.page.keyboard.press("ArrowDown");
    await app.page.keyboard.press("Enter");
    assert.equal(await app.text(), typed(ORIGINAL, "<persName"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 zero-width and bidirectional control characters are shown, each named by its code point, and saved as they are", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const marksBefore = await app.page.locator(".cm-specialChar").count();
    await caretAfter(app.page, "Liebe Frau Meingast!");
    // Zero width space, zero width joiner, right-to-left override, pop directional formatting, word joiner.
    const invisible = "​‍‮‬⁠";
    await app.page.keyboard.insertText(invisible);
    const titles = await app.page.locator(".cm-line", { hasText: "Liebe Frau Meingast!" }).first().locator(".cm-specialChar").evaluateAll((els) => els.map((el) => el.getAttribute("title")));
    assert.deepEqual(titles, ["Unsichtbares Zeichen U+200B", "Unsichtbares Zeichen U+200D", "Unsichtbares Zeichen U+202E", "Unsichtbares Zeichen U+202C", "Unsichtbares Zeichen U+2060"]);
    assert.equal(marksBefore, 0, "the letter as opened already shows a marked character");
    await save(app.page, /Gespeichert in/);
    sameWrites(await app.writes(), [utf8(typed(ORIGINAL, invisible))]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a file dropped on the open document is opened through the opening path and not inserted into it", async () => {
  const app = await openLetter(browser, server.origin, BOTH_MANIFESTS);
  try {
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER }]);
    await shown(app.page, OTHER_NAME);
    assert.equal(await app.text(), OTHER.toString("utf8"), "the editor does not hold the dropped file as it is");
    assert.equal(await app.page.locator("#doc-meta").textContent(), `${OTHER_NAME} | Signatur SZ-AAP/B3.0 | Stefan Zweig Digital`);
    assert.equal(await saveState(app.page), "", "a dropped file counts as unsaved work");
    await save(app.page, /Nichts gespeichert/);
    assert.match(await status(app.page), /^Nichts gespeichert: o_szd\.1481\.tei\.xml ist seit dem Öffnen unverändert\./);
    assert.equal((await app.writes()).length, 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a file dropped on the start page opens, as the picker opens it", async () => {
  const app = await openEditor(browser, server.origin, { expected: [OTHER_MANIFEST] });
  try {
    await dropFiles(app.page, "#start", [{ name: OTHER_NAME, bytes: OTHER }]);
    await shown(app.page, OTHER_NAME);
    assert.equal(await app.text(), OTHER.toString("utf8"));
    assert.equal(await app.page.locator("#start").isHidden(), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a file dropped on unsaved work asks first, keeping the work leaves the text as it is, and discarding opens the file", async () => {
  const app = await openLetter(browser, server.origin, BOTH_MANIFESTS);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER }]);
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 3000 }).catch(() => {});
    assert.equal(await app.page.locator("#ask-title").textContent(), "Ungespeicherte Änderungen");
    await app.page.click("#ask-actions button[value='']");
    assert.equal(await app.text(), typed(ORIGINAL, " X"), "keeping the work changed the text");
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER }]);
    await app.page.waitForSelector("#ask-dialog[open]");
    await app.page.click("#ask-actions button[value='discard']");
    await shown(app.page, OTHER_NAME);
    assert.equal(await app.text(), OTHER.toString("utf8"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 two files dropped at once open none, and the message says why", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await dropFiles(app.page, ".cm-content", [
      { name: OTHER_NAME, bytes: OTHER },
      { name: "o_szd.1222.tei.xml", bytes: LETTER },
    ]);
    await app.page.waitForFunction(() => /Nicht geöffnet/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert.equal(await status(app.page), "Nicht geöffnet: 2 Dateien wurden abgelegt. Der Editor öffnet eine Datei auf einmal.");
    assert.equal(await app.text(), ORIGINAL);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-03 TC-FID-05 a dropped UTF-16 file without a byte order mark is refused with its reason, and the open text stays", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER_UTF16 }]);
    await app.page.waitForFunction(() => /Nicht geöffnet/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert.equal(
      await status(app.page),
      "Nicht geöffnet: o_szd.1481.tei.xml ist in UTF-16LE ohne Byte-Order-Mark kodiert, erkennbar an den Nullbytes zwischen den ersten Zeichen. Der Editor öffnet nur UTF-8, damit beim Speichern kein Zeichen verändert wird.",
    );
    assert.equal(await app.text(), ORIGINAL);
    assert.equal(await app.page.locator("#doc-meta").textContent(), "o_szd.1222.tei.xml | Signatur SZ-SAM/B7.52 | Stefan Zweig Digital");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-03 a UTF-16 file of ASCII characters without a byte order mark does not open through the picker", async () => {
  const app = await openEditor(browser, server.origin, { bytes: OTHER_UTF16, name: OTHER_NAME, expected: [] });
  try {
    await app.page.click("#start-open");
    await app.page.waitForFunction(() => !!document.getElementById("start-note")?.textContent || !!document.getElementById("doc-meta")?.textContent, null, { timeout: 3000 }).catch(() => {});
    // Without a document the reason stands on the start page, where it is seen and announced.
    assert.match(await app.page.locator("#start-note").innerText(), /^Nicht geöffnet: o_szd\.1481\.tei\.xml ist in UTF-16LE ohne Byte-Order-Mark kodiert/);
    assert.equal(await app.page.locator("#start-note").isVisible(), true, "the reason is not visible");
    assert.equal(await app.page.locator("#start").isVisible(), true, "the start page gave way to a document");
    assert.equal(await app.text(), "", "the editor holds text of the refused file");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 text dragged into the XML view is still inserted, since only files take the opening path", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const dataTransfer = await app.page.evaluateHandle(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "Kapuzinerberg");
      return dt;
    });
    const DRAGGED = "Kapuzinerberg";
    assert.ok(!ORIGINAL.includes(DRAGGED));
    const line = app.page.locator(".cm-line", { hasText: "Liebe Frau Meingast!" }).first();
    await line.scrollIntoViewIfNeeded();
    const box = await line.boundingBox();
    const at = { clientX: (box?.x ?? 0) + (box?.width ?? 0) - 2, clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
    for (const type of ["dragenter", "dragover", "drop"]) await line.dispatchEvent(type, { dataTransfer, ...at });
    assert.equal((await app.text()).replace(DRAGGED, ""), ORIGINAL, "the dragged text is not in the document, or more than its place changed");
    assert.equal((await app.text()).length, ORIGINAL.length + DRAGGED.length);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** Waits until the status area says `pattern`, or gives up. @param {import("playwright").Page} page @param {RegExp} pattern */
const says = (page, pattern) => page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.innerText ?? ""), pattern.source, { timeout: 3000 }).catch(() => {});

test("TC-FID-03 TC-FID-05 a dropped UTF-32 file with a byte order mark is refused as UTF-32 in its byte order", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const points = [..."﻿" + OTHER.toString("utf8")].map((c) => /** @type {number} */ (c.codePointAt(0)));
    const bytes = new Uint8Array(points.length * 4);
    points.forEach((p, i) => new DataView(bytes.buffer).setUint32(i * 4, p, true));
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes }]);
    await says(app.page, /Nicht geöffnet/);
    assert.equal(await status(app.page), "Nicht geöffnet: o_szd.1481.tei.xml ist in UTF-32LE mit Byte-Order-Mark kodiert. Der Editor öffnet nur UTF-8, damit beim Speichern kein Zeichen verändert wird.");
    assert.equal(await app.text(), ORIGINAL);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a file dropped while a dialog is open is refused, so the dialog never writes into a document that replaced its own", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await press(app.page, "#actions-button");
    await app.page.waitForSelector("#actions-dialog[open]");
    await dropFiles(app.page, "#actions-dialog", [{ name: OTHER_NAME, bytes: OTHER }]);
    await says(app.page, /Nicht geöffnet/);
    assert.equal(await status(app.page), "Nicht geöffnet: Ein Dialog ist offen. Bitte zuerst den Dialog schließen und die Datei dann erneut ablegen.");
    assert.equal(await app.text(), ORIGINAL);
    assert.ok((await app.page.locator("#doc-meta").textContent())?.startsWith("o_szd.1222.tei.xml"));
    assert.equal(await app.page.locator("#actions-dialog").isVisible(), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a dropped file opens by the ending the file input names, in any letter case, and any other file is refused with the endings and the way through „Öffnen“", async () => {
  const app = await openLetter(browser, server.origin, BOTH_MANIFESTS);
  try {
    const refusal = (/** @type {string} */ name) => `Nicht geöffnet: ${name} hat nicht die Endung .xml oder .txt. Abgelegt werden können Dateien mit der Endung .xml oder .txt, jede andere Datei lässt sich über „Öffnen“ wählen.`;
    // Without an ending the type is only the guess of the system, so it does not open, whatever it claims. A .txt becomes a new document (new-document.test.mjs).
    for (const file of [{ name: "o_szd.1481.doc", type: "text/plain" }, { name: "o_szd.1481", type: "application/xml" }]) {
      await dropFiles(app.page, ".cm-content", [{ ...file, bytes: OTHER }]);
      await says(app.page, /Nicht geöffnet/);
      assert.equal(await status(app.page), refusal(file.name));
      assert.equal(await app.text(), ORIGINAL);
    }
    // Each file carries its own name in a comment, so each opening is proven by its own text and name.
    for (const name of ["o_szd.1481.XML", "o_szd.1481.tei.xml"]) {
      const text = `${OTHER.toString("utf8")}<!-- ${name} -->\n`;
      await dropFiles(app.page, ".cm-content", [{ name, bytes: Buffer.from(text, "utf8"), type: "" }]);
      await app.page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), name, { timeout: 8000 });
      assert.equal(await app.text(), text, name);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
test("TC-FID-05 a file dropped on the text view takes the opening path and is not inserted", async () => {
  const app = await openLetter(browser, server.origin, BOTH_MANIFESTS);
  try {
    await app.page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 8000 });
    await app.page.click("#view-text");
    await app.page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true", null, { timeout: 5000 });
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER }]);
    await shown(app.page, OTHER_NAME);
    assert.equal(await app.text(), OTHER.toString("utf8"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-05 a file dropped while a save writes is refused with the reason, and the save completes", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type("a");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.slow = 800));
    await app.page.keyboard.press("Control+s");
    await app.page.waitForTimeout(100);
    await dropFiles(app.page, ".cm-content", [{ name: OTHER_NAME, bytes: OTHER }]);
    await says(app.page, /gerade gespeichert/);
    assert.equal(await status(app.page), "o_szd.1222.tei.xml wird gerade gespeichert. Erst danach lässt sich ein anderes Dokument öffnen.");
    await says(app.page, /Gespeichert in/);
    await app.page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 10000 }).catch(() => {});
    sameWrites(await app.writes(), [utf8(typed(ORIGINAL, "a"))]);
    assert.equal(await app.text(), typed(ORIGINAL, "a"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
