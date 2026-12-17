// The save path in a real browser, from the click on save to the bytes handed
// to the file handle (TC-SAV-02 to TC-SAV-07, TC-FID-03). Every expected file
// is the opened file with the edits the case describes, written here by hand.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { caretAfter, docState, LETTER, launch, openEditor, openLetter, sameWrites, save, saveState, startServer, status } from "./harness.mjs";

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
/** The letter after typing at the end of the salutation line. */
const typed = (/** @type {string} */ text, /** @type {string} */ insert) => text.replace(LINE, LINE + insert);
const utf8 = (/** @type {string} */ s) => Buffer.from(s, "utf8");

/** Today in the local calendar, as the editor dates its record. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The letter with the pseudonym E01 declared in titleStmt and today's work recorded in a new revisionDesc. */
function recorded(/** @type {string} */ text) {
  return text
    .replace(
      "      </titleStmt>",
      '        <respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>\n      </titleStmt>',
    )
    .replace(
      "  </teiHeader>",
      `    <revisionDesc>\n      <change when="${today()}" who="#editor-E01">Bearbeitet im teiCrafter SZD.</change>\n    </revisionDesc>\n  </teiHeader>`,
    );
}

/** A title that carries the editor's identifier through a character reference, which the scanner reads as written and a parser decodes. */
const AMBIGUOUS = ORIGINAL.replace("<title>", '<title xml:id="editor&#45;E01">');

test("TC-SAV-02 saving an unedited file writes nothing and says so", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await save(app.page, /Nichts gespeichert/);
    assert.equal((await app.writes()).length, 0);
    assert.match(await status(app.page), /^Nichts gespeichert: /);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-02 with an initials code an unedited file stays unwritten, and an edit writes the edit with the record", async () => {
  const app = await openLetter(browser, server.origin, { code: "E01" });
  try {
    await save(app.page, /Nichts gespeichert/);
    assert.equal((await app.writes()).length, 0, "an unedited file was written");
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in/);
    const writes = await app.writes();
    assert.equal(writes.length, 1);
    sameWrites(writes, [utf8(recorded(typed(ORIGINAL, " X")))]);
    assert.equal(await saveState(app.page), "");
    await save(app.page, /Nichts gespeichert/);
    assert.equal((await app.writes()).length, 1, "saving the saved text again wrote it again");
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 a record whose identifier the parser does not find exactly once is not written, the text of the person is", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(AMBIGUOUS), code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in/);
    const writes = await app.writes();
    assert.equal(writes.length, 1);
    sameWrites(writes, [utf8(typed(AMBIGUOUS, " X"))]);
    const message = await status(app.page);
    assert.match(message, /Bearbeitung als E01 wurde nicht vermerkt/);
    assert.match(message, /editor-E01, auf die der Eintrag verweist, steht 2-mal als xml:id im Dokument/);
    assert.equal(await app.page.getAttribute("#xml-status", "data-state"), "error");
    assert.equal(await saveState(app.page), "");
    assert.deepEqual(app.unexpected(), []);
  } finally {
    await app.close();
  }
});

/** Without the HTR markers of the three marker actions the letter has no open spot, so it can be accepted once valid. @param {string} text */
const withoutMarkers = (text) => text.replace(/~~([^~\n<>]+?)~~/g, "$1").replace(/([^\s<>[\]{}]+)\[\?\]/g, "$1").replace(/\{([^{}\n<>]+)\}/g, "$1");

test("TC-SAV-04 an accepted text edited afterwards is saved with the acceptance withdrawn, beside the declared editor and the acceptance record", { timeout: 60000 }, async () => {
  const ready = withoutMarkers(ORIGINAL);
  const app = await openLetter(browser, server.origin, { bytes: utf8(ready), code: "E02" });
  try {
    await app.page.click("#check-button");
    await app.page.waitForSelector("#accept:not([hidden])", { timeout: 50000 });
    await app.page.click("#accept");
    await app.page.waitForFunction(() => /^Abgenommen/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 50000 });
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in/);
    assert.match(await status(app.page), /Die Abnahme wurde zurückgenommen/);
    const expected = typed(ready, " X")
      .replace(
        "      </titleStmt>",
        '        <respStmt xml:id="editor-E02"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E02</name></respStmt>\n      </titleStmt>',
      )
      .replace(
        "  </teiHeader>",
        `    <revisionDesc status="draft">\n      <change when="${today()}" status="approved" who="#editor-E02">Abgenommen im teiCrafter SZD.</change>\n    </revisionDesc>\n  </teiHeader>`,
      );
    sameWrites(await app.writes(), [utf8(expected)]);
    assert.deepEqual(app.unexpected(), []);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 an acceptance whose record does not pass the check is not given", { timeout: 60000 }, async () => {
  const ready = withoutMarkers(AMBIGUOUS);
  const app = await openLetter(browser, server.origin, { bytes: utf8(ready), code: "E01" });
  try {
    await app.page.click("#check-button");
    await app.page.waitForSelector("#accept:not([hidden])", { timeout: 50000 });
    await app.page.click("#accept");
    await app.page.waitForFunction(() => /Abgenommen|Nicht abgenommen/.test(document.getElementById("xml-status")?.innerText ?? ""));
    const message = await status(app.page);
    assert.match(message, /^Nicht abgenommen: /);
    assert.match(message, /editor-E01, auf die der Eintrag verweist, steht 2-mal als xml:id im Dokument/);
    await save(app.page, /Nichts gespeichert/);
    assert.equal((await app.writes()).length, 0, "the acceptance reached the file");
    assert.deepEqual(app.unexpected(), []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 TC-FID-03 a text with a lone surrogate is never encoded and written", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    // A paste as the clipboard delivers it, through the editor's own paste handling.
    await app.page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "\uD800");
      document.querySelector(".cm-content")?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await save(app.page, /Nicht gespeichert/);
    assert.equal((await app.writes()).length, 0, "a text with a lone surrogate was written");
    assert.match(await status(app.page), /^Nicht gespeichert: .*Zeile 39/);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 a file counts as saved only when the bytes read back equal the bytes encoded", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.corrupt = true));
    await save(app.page, /Nicht gespeichert|nicht bestätigt|Gespeichert in/);
    assert.match(await status(app.page), /zurückgelesen.*vielleicht geschrieben.*unbekannt/);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.corrupt = false));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]");
    // The failed write changed the file on disk, so the next save asks before it overwrites, and names why.
    assert.equal(await app.page.isVisible("#ask-dialog"), true);
    assert.match(await app.page.locator("#ask-text").innerText(), /nicht bestätigt/);
    await app.page.click("#ask-actions button[value='overwrite']");
    await app.page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    const writes = await app.writes();
    sameWrites([writes[writes.length - 1]], [utf8(typed(ORIGINAL, " X"))]);
    assert.equal(await saveState(app.page), "");
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a file changed on disk since it was read is not overwritten without the person's choice", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.mtime += 60000));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]");
    assert.equal(await app.page.locator("#ask-title").innerText(), "Datei auf der Festplatte geändert");
    await app.page.click("#ask-actions button[value='']");
    await app.page.waitForFunction(() => /Nicht gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.equal((await app.writes()).length, 0);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]");
    await app.page.click("#ask-actions button[value='overwrite']");
    await app.page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    sameWrites(await app.writes(), [utf8(typed(ORIGINAL, " X"))]);
  } finally {
    await app.close();
  }
});

for (const [failure, how] of [
  ["fail", "a write the disk refuses"],
  ["lost", "a write that ends but leaves the file on disk as it was"],
]) {
  test(`TC-SAV-05 TC-SAV-06 after a conflict and the choice to overwrite, ${how} is never reported as saved, and the work stays open and recoverable`, async () => {
    const app = await openLetter(browser, server.origin);
    try {
      const { page } = app;
      await caretAfter(page, "Liebe Frau Meingast!");
      await page.keyboard.type(" X");
      await page.evaluate((f) => {
        const disk = /** @type {any} */ (window).__disk;
        disk.mtime += 60000;
        disk[f] = true;
      }, failure);
      await page.click("#tei-save");
      await page.waitForSelector("#ask-dialog[open]");
      await page.click("#ask-actions button[value='overwrite']");
      await page.waitForFunction(() => /Gespeichert in|Nicht gespeichert|nicht bestätigt|vielleicht/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 });
      // A confirmation that came late would still be a false one.
      await page.waitForTimeout(500);
      assert.doesNotMatch(await status(page), /Gespeichert in/);
      assert.equal(await saveState(page), "Ungespeicherte Änderungen");
      assert.equal(await editorText(app), typed(ORIGINAL, " X"));
      assert.ok(await page.isHidden("#start"), "the document was closed");
      assert.match((await page.locator("#doc-meta").textContent()) ?? "", /^o_szd\.1222\.tei\.xml/);
      assert.equal(await page.evaluate(() => new TextDecoder().decode(/** @type {any} */ (window).__disk.bytes)), ORIGINAL, "the file on disk changed");
      // Once the disk takes writes again, the same work is saved.
      await page.evaluate((f) => (/** @type {any} */ (window).__disk[f] = false), failure);
      await page.click("#tei-save");
      await page.waitForSelector("#ask-dialog[open]", { timeout: 3000 }).catch(() => {});
      if (await page.isVisible("#ask-dialog")) await page.click("#ask-actions button[value='overwrite']");
      await page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 15000 });
      const writes = await app.writes();
      sameWrites([writes[writes.length - 1]], [utf8(typed(ORIGINAL, " X"))]);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

test("TC-SAV-07 an error in the step before saving reaches the status area and the text stays unsaved", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    // The parser the step before saving calls fails, as it would on a broken browser build.
    await app.page.evaluate(() => {
      DOMParser.prototype.parseFromString = () => {
        throw new Error("Parser im Test ausgefallen");
      };
    });
    await save(app.page, /Nicht gespeichert/);
    assert.match(await status(app.page), /^Nicht gespeichert: .*Parser im Test ausgefallen/);
    assert.equal((await app.writes()).length, 0);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 an error and a rejection nobody awaits reach the status area with their cause", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => {
      Promise.reject(new Error("Ablehnung ohne Empfänger"));
    });
    await app.page.waitForFunction(() => /Ablehnung ohne Empfänger/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert.match(await status(app.page), /Ablehnung ohne Empfänger/);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    await app.page.evaluate(() => {
      setTimeout(() => {
        throw new Error("Fehler ohne Empfänger");
      });
    });
    await app.page.waitForFunction(() => /Fehler ohne Empfänger/.test(document.getElementById("xml-status")?.innerText ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert.match(await status(app.page), /Fehler ohne Empfänger/);
  } finally {
    await app.close();
  }
});

/** The letter as accepted: a revisionDesc with the status approved and the record of the acceptance. */
const APPROVED = ORIGINAL.replace(
  "  </teiHeader>",
  '    <revisionDesc status="approved">\n      <change when="2026-01-01" status="approved">x</change>\n    </revisionDesc>\n  </teiHeader>',
);
/** The same text with the acceptance withdrawn, as saving after an edit writes it. @param {string} text */
const withdrawn = (text) => text.replace('<revisionDesc status="approved">', '<revisionDesc status="draft">');
/** The text of the editor, compared as a string. @param {{ text: () => Promise<string> }} app */
const editorText = (app) => app.text();

test("TC-SAV-04 an accepted text edited into one that is not well-formed is saved with the acceptance withdrawn", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(APPROVED) });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" a < b");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(withdrawn(typed(APPROVED, " a < b")))]);
    assert.match(await status(app.page), /Die Abnahme wurde zurückgenommen/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 an acceptance the scanner cannot reach is written as it stands, and message and state say the file keeps it", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(APPROVED) });
  try {
    await caretAfter(app.page, "o_szd.1222</idno>");
    await app.page.keyboard.type(" <!x");
    await app.page.waitForFunction(() => /Rücknahme/.test(document.getElementById("doc-state-detail")?.textContent ?? ""), null, { timeout: 3000 }).catch(() => {});
    assert.deepEqual(await docState(app.page), ["Abgenommen", "seither geändert, die Rücknahme lässt sich nicht schreiben"]);
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(APPROVED.replace('<idno type="objectId">o_szd.1222</idno>', '<idno type="objectId">o_szd.1222</idno> <!x'))]);
    assert.match(await status(app.page), /Die Abnahme ließ sich nicht zurücknehmen.*weiter als abgenommen gespeichert/);
  } finally {
    await app.close();
  }
});

/** The letter with the editor E01 declared, as after an earlier save. */
const DECLARED = ORIGINAL.replace(
  "      </titleStmt>",
  '        <respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>\n      </titleStmt>',
);

test("TC-SAV-03 on a text that is not well-formed the record is not written, the person's text is, and a notice says when the record follows", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(DECLARED), code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" a < b");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(typed(DECLARED, " a < b"))]);
    assert.match(await status(app.page), /Bearbeitung als E01 wurde nicht vermerkt.*nicht wohlgeformt.*mit dem nächsten Speichern eines wohlgeformten Textes/);
    assert.notEqual(await app.page.getAttribute("#xml-status", "data-state"), "error");
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 an identifier after a construct the scanner cannot read is not counted on, so no record points to it", async () => {
  // The scanner stops at " a < b", so it would count editor-E01 once; the parser refuses the text, so nothing is counted at all.
  const twice = DECLARED.replace("<lb/>Liebe Frau Meingast!", '<lb/>Liebe Frau Meingast! a < b\n        <seg xml:id="editor-E01">dup</seg>');
  const app = await openLetter(browser, server.origin, { bytes: utf8(twice), code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast! a < b");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(twice.replace("a < b\n", "a < b X\n"))]);
    assert.match(await status(app.page), /Bearbeitung als E01 wurde nicht vermerkt/);
  } finally {
    await app.close();
  }
});

/** An element of another namespace named revisionDesc before the real one, which all readers ignore. */
const FOREIGN = APPROVED.replace("  <teiHeader>\n", '  <teiHeader>\n    <x:revisionDesc xmlns:x="urn:example" status="approved"/>\n');

test("TC-SEC-02 TC-SAV-04 a foreign-namespace revisionDesc before the TEI revisionDesc does not block withdrawal", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(FOREIGN), code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in/);
    const expected = withdrawn(typed(FOREIGN, " X"))
      .replace(
        "      </titleStmt>",
        '        <respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>\n      </titleStmt>',
      )
      .replace("x</change>\n", `x</change>\n      <change when="${today()}" who="#editor-E01">Bearbeitet im teiCrafter SZD.</change>\n`);
    sameWrites(await app.writes(), [utf8(expected)]);
    const message = await status(app.page);
    assert.match(message, /Die Abnahme wurde zurückgenommen/);
    assert.match(message, /Die Bearbeitung als E01 wurde vermerkt\./);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 a withdrawal that fails its check is named with its own reason, and the record that passes is written", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(APPROVED), code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    // Simulate a parser read-back that still reports status="approved" on the withdrawal check only.
    await app.page.evaluate(() => {
      const orig = DOMParser.prototype.parseFromString;
      let armed = true;
      DOMParser.prototype.parseFromString = function (str, type) {
        const doc = orig.call(this, str, type);
        if (armed && typeof str === "string" && str.includes('status="draft"')) {
          armed = false;
          doc.getElementsByTagNameNS("http://www.tei-c.org/ns/1.0", "revisionDesc")[0]?.setAttribute("status", "approved");
        }
        return doc;
      };
    });
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    const expected = typed(APPROVED, " X")
      .replace(
        "      </titleStmt>",
        '        <respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>\n      </titleStmt>',
      )
      .replace("x</change>\n", `x</change>\n      <change when="${today()}" who="#editor-E01">Bearbeitet im teiCrafter SZD.</change>\n`);
    sameWrites(await app.writes(), [utf8(expected)]);
    const message = await status(app.page);
    assert.match(message, /Die Abnahme ließ sich nicht zurücknehmen.*„approved“ statt „draft“/);
    assert.match(message, /Die Bearbeitung als E01 wurde vermerkt\./);
    assert.doesNotMatch(message, /Bearbeitung als E01 wurde nicht vermerkt/);
    assert.deepEqual(await docState(app.page), ["Abgenommen", "seither geändert, die Rücknahme lässt sich nicht schreiben"]);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 undoing the withdrawal after a save leaves no false acceptance, and undoing back to the accepted text keeps it", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(APPROVED) });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in/);
    await app.page.keyboard.press("Control+z");
    assert.equal(await editorText(app), typed(APPROVED, " X"), "the undo did not take the withdrawal back");
    await app.page.waitForTimeout(600);
    assert.deepEqual(await docState(app.page), ["Abgenommen", "seither geändert"]);
    await save(app.page, /Gespeichert in|Nichts gespeichert/);
    let writes = await app.writes();
    assert.equal(writes.length, 2);
    sameWrites([writes[1]], [utf8(withdrawn(typed(APPROVED, " X")))]);
    await app.page.keyboard.press("Control+z");
    await app.page.keyboard.press("Control+z");
    assert.equal(await editorText(app), APPROVED);
    await app.page.waitForTimeout(600);
    assert.deepEqual(await docState(app.page), ["Abgenommen", ""]);
    await save(app.page, /Gespeichert in|Nichts gespeichert/);
    writes = await app.writes();
    sameWrites([writes[writes.length - 1]], [utf8(APPROVED)]);
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 the record enters the editor only after the write, so a cancelled save leaves the editor as it was", async () => {
  const app = await openLetter(browser, server.origin, { code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.mtime += 60000));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]");
    await app.page.click("#ask-actions button[value='']");
    await app.page.waitForFunction(() => /Nicht gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.equal((await app.writes()).length, 0);
    assert.equal(await editorText(app), typed(ORIGINAL, " X"));
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 a write that hangs ends at the time limit, and the editor keeps the text without the record", async () => {
  const app = await openLetter(browser, server.origin, { code: "E01", limit: 300 });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hang = true));
    await save(app.page, /Nicht gespeichert|Gespeichert in/);
    assert.match(await status(app.page), /^Nicht gespeichert: Das Schreiben hat nicht innerhalb von 0,3 s geantwortet/);
    assert.equal((await app.writes()).length, 0);
    assert.equal(await editorText(app), typed(ORIGINAL, " X"));
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 a read-back that hangs reports a write that may have happened, and the next save names that cause", async () => {
  const app = await openLetter(browser, server.origin, { limit: 300 });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = true));
    await save(app.page, /Nicht gespeichert|Gespeichert in|vielleicht/);
    const message = await status(app.page);
    assert.match(message, /vielleicht geschrieben/);
    assert.match(message, /unbekannt/);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = false));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 });
    assert.match(await app.page.locator("#ask-text").innerText(), /nicht bestätigt/);
    assert.doesNotMatch(await app.page.locator("#ask-text").innerText(), /Git-Pull/);
    await app.page.click("#ask-actions button[value='overwrite']");
    await app.page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    const writes = await app.writes();
    sameWrites([writes[writes.length - 1]], [utf8(typed(ORIGINAL, " X"))]);
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 a save whose bytes are confirmed stays saved when the digest of the disk state fails afterwards, and the next save asks first", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    // The digest fails once the file holds a write, that is after the read-back confirmed the bytes.
    await page.evaluate(() => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = (/** @type {any} */ algorithm, /** @type {any} */ data) => (/** @type {any} */ (window).__disk.writes.length ? Promise.reject(new Error("digest failed")) : digest(algorithm, data));
    });
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /Nicht gespeichert|Gespeichert in/);
    const message = await status(page);
    assert.match(message, /^Gespeichert in o_szd\.1222\.tei\.xml\./);
    assert.match(message, /nicht festhalten, daher fragt er vor dem nächsten Speichern nach/);
    assert.doesNotMatch(message, /Nicht gespeichert/);
    assert.notEqual(await saveState(page), "Ungespeicherte Änderungen");
    sameWrites(await app.writes(), [utf8(typed(ORIGINAL, " X"))]);
    await caretAfter(page, "Liebe Frau Meingast! X");
    await page.keyboard.type("Y");
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]", { timeout: 5000 }).catch(() => {});
    assert.equal(await page.isVisible("#ask-dialog"), true, "the next save overwrote without asking");
    assert.equal((await app.writes()).length, 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 the modification time comes from the read-back, so another program's write right after it is not adopted", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.bump = true));
    await save(app.page, /Gespeichert in/);
    await caretAfter(app.page, "Liebe Frau Meingast! X");
    await app.page.keyboard.type("Y");
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 }).catch(() => {});
    assert.equal(await app.page.isVisible("#ask-dialog"), true, "the file changed by another program was overwritten without asking");
    assert.equal((await app.writes()).length, 1);
  } finally {
    await app.close();
  }
});

const PROPOSALS = JSON.stringify({ document: "o_szd.1222", proposals: [{ id: "p1", element: "persName", text: "Meingast", context: { before: "Liebe Frau ", after: "!" } }] });
/** A title that carries the reviewer role's identifier through a character reference. */
const AMBIGUOUS_ROLE = ORIGINAL.replace("<title>", '<title xml:id="resp&#45;editor-review">');

test("TC-SAV-03 a proposal whose role declaration does not pass the check is not accepted, and the reason is shown", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(AMBIGUOUS_ROLE) });
  try {
    await app.page.setInputFiles("#proposals-file", { name: "vorschlaege.json", mimeType: "application/json", buffer: Buffer.from(PROPOSALS) });
    await app.page.waitForSelector(".cm-proposal");
    await app.page.click(".cm-proposal");
    await app.page.waitForSelector("#proposal-card:not([hidden])");
    await app.page.click("#proposal-accept");
    await app.page.waitForTimeout(300);
    assert.equal(await editorText(app), AMBIGUOUS_ROLE, "the proposal was accepted although its declaration fails the check");
    assert.match(await status(app.page), /nicht übernommen.*resp-editor-review, auf die der Eintrag verweist, steht 2-mal/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-02 a document from the list has no file yet, so saving it unedited writes it through the picker without a record", async () => {
  const app = await openEditor(browser, server.origin, { bytes: new Uint8Array(), code: "E01", path: "/?doc=data/o_szd.1222.tei.xml" });
  try {
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("o_szd"));
    await save(app.page, /Gespeichert in|Nichts gespeichert|Nicht gespeichert/);
    sameWrites(await app.writes(), [LETTER]);
    assert.match(await status(app.page), /^Gespeichert in o_szd\.1222\.tei\.xml\./);
  } finally {
    await app.close();
  }
});

test("TC-SAV-02 without File System Access a document from the list is saved unedited as a download", async () => {
  const app = await openEditor(browser, server.origin, { picker: false, code: "E01", path: "/?doc=data/o_szd.1222.tei.xml" });
  try {
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("o_szd"));
    const download = app.page.waitForEvent("download", { timeout: 5000 });
    await app.page.click("#tei-save");
    const file = await download;
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    sameWrites([Buffer.concat(chunks)], [LETTER]);
    assert.match(await status(app.page), /als Download übergeben/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 an error event without an error object does not reach the status area", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await app.page.evaluate(() => window.dispatchEvent(new ErrorEvent("error", { message: "Rauschen ohne Fehlerobjekt" })));
    await app.page.waitForTimeout(200);
    assert.doesNotMatch(await status(app.page), /Rauschen ohne Fehlerobjekt/);
  } finally {
    await app.close();
  }
});

/** Opens the question, which takes the focus from the editor, and answers it with a click. @param {import("playwright").Page} page @param {string} value */
async function answer(page, value) {
  await page.click("#tei-save");
  await page.waitForSelector("#ask-dialog[open]");
  await page.click(`#ask-actions button[value='${value}']`);
  await page.waitForFunction(() => /Gespeichert in|Nicht gespeichert|nicht bestätigt/.test(document.getElementById("xml-status")?.innerText ?? ""));
}

test("TC-SAV-03 the entries of a save answered through the question reach the editor, which then equals the file", async () => {
  const app = await openLetter(browser, server.origin, { code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.mtime += 60000));
    await answer(app.page, "overwrite");
    const expected = recorded(typed(ORIGINAL, " X"));
    sameWrites(await app.writes(), [utf8(expected)]);
    assert.equal(await editorText(app), expected);
    assert.equal(await saveState(app.page), "");
    assert.doesNotMatch(await status(app.page), /währenddessen/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 a withdrawal written after the question reaches the editor, so its state shows what the file says", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(APPROVED) });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.mtime += 60000));
    await answer(app.page, "overwrite");
    assert.equal(await editorText(app), withdrawn(typed(APPROVED, " X")));
    assert.notEqual((await docState(app.page))[0], "Abgenommen");
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 a caret movement during a slow write does not keep the entries out of the editor, and the caret stays where the person put it", async () => {
  const app = await openLetter(browser, server.origin, { code: "E01" });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.slow = 800));
    await app.page.click("#tei-save");
    await caretAfter(app.page, "Hotel Westminster");
    const line = await app.page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const v = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      return v.state.doc.lineAt(v.state.selection.main.head).text;
    });
    await app.page.waitForFunction(() => /Gespeichert in|Nicht gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""));
    const expected = recorded(typed(ORIGINAL, " X"));
    sameWrites(await app.writes(), [utf8(expected)]);
    assert.equal(await editorText(app), expected);
    const after = await app.page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const v = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const head = v.state.selection.main.head;
      return { text: v.state.doc.lineAt(head).text, atEnd: head === v.state.doc.lineAt(head).to };
    });
    assert.deepEqual(after, { text: line, atEnd: true });
  } finally {
    await app.close();
  }
});

test("TC-SAV-03 the first save of a document without a file, through a picker that takes the focus, brings the entries into the editor", async () => {
  const app = await openEditor(browser, server.origin, { bytes: new Uint8Array(), code: "E01", path: "/?doc=data/o_szd.1222.tei.xml" });
  try {
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("o_szd"));
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    const expected = recorded(typed(ORIGINAL, " X"));
    sameWrites(await app.writes(), [utf8(expected)]);
    assert.equal(await editorText(app), expected);
    assert.equal(await saveState(app.page), "");
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 after an unconfirmed write a text equal to the opened one is not taken as saved, and the next save asks with that cause", async () => {
  const app = await openLetter(browser, server.origin, { limit: 300 });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = true));
    await save(app.page, /nicht bestätigt|Gespeichert in|Nicht gespeichert/);
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = false));
    await caretAfter(app.page, "Liebe Frau Meingast! X");
    await app.page.keyboard.press("Control+z");
    assert.equal(await editorText(app), ORIGINAL);
    assert.notEqual(await saveState(app.page), "");
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 }).catch(() => {});
    assert.match(await app.page.locator("#ask-text").innerText(), /nicht bestätigt/);
    await app.page.click("#ask-actions button[value='overwrite']");
    await app.page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    const writes = await app.writes();
    sameWrites([writes[writes.length - 1]], [LETTER]);
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 after a close that did not answer the next save asks, although the time on disk is unchanged", async () => {
  const app = await openLetter(browser, server.origin, { limit: 300 });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangClose = true));
    await save(app.page, /nicht bestätigt|Gespeichert in|Nicht gespeichert/);
    assert.match(await status(app.page), /Abschließen des Schreibens.*vielleicht geschrieben/);
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangClose = false));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 }).catch(() => {});
    assert.equal(await app.page.isVisible("#ask-dialog"), true, "the next save wrote without naming the unconfirmed write");
    assert.match(await app.page.locator("#ask-text").innerText(), /nicht bestätigt/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-05 an unconfirmed write into a newly chosen file is remembered, and the next save names that file and the cause", async () => {
  const app = await openEditor(browser, server.origin, { bytes: new Uint8Array(), limit: 300, path: "/?doc=data/o_szd.1222.tei.xml" });
  try {
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("o_szd"));
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = true));
    await save(app.page, /nicht bestätigt|Gespeichert in|Nicht gespeichert/);
    assert.match(await status(app.page), /vielleicht geschrieben/);
    await app.page.evaluate(() => (/** @type {any} */ (window).__disk.hangBack = false));
    await app.page.click("#tei-save");
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 }).catch(() => {});
    assert.match(await app.page.locator("#ask-text").innerText(), /o_szd\.1222\.tei\.xml wurde nicht bestätigt/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-02 without File System Access the entries enter the editor when the download is handed over, and one undo takes them back", async () => {
  const app = await openEditor(browser, server.origin, { picker: false, code: "E01" });
  try {
    await app.page.setInputFiles("#tei-file", { name: "o_szd.1222.tei.xml", mimeType: "application/xml", buffer: LETTER });
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("o_szd"));
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    const download = app.page.waitForEvent("download", { timeout: 5000 });
    await app.page.click("#tei-save");
    const chunks = [];
    for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
    const expected = recorded(typed(ORIGINAL, " X"));
    sameWrites([Buffer.concat(chunks)], [utf8(expected)]);
    assert.equal(await editorText(app), expected);
    assert.equal(await saveState(app.page), "Als Download übergeben, Ankunft nicht bestätigt");
    await app.page.keyboard.press("Control+z");
    assert.equal(await editorText(app), typed(ORIGINAL, " X"));
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
  } finally {
    await app.close();
  }
});

test("TC-SAV-07 a time limit set by a script after loading does not shorten the limit of a save", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    await app.page.evaluate(() => {
      /** @type {any} */ (window).__teiCrafterSaveLimit = 100;
      /** @type {any} */ (window).__disk.slow = 600;
    });
    await caretAfter(app.page, "Liebe Frau Meingast!");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    assert.match(await status(app.page), /^Gespeichert in/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 an acceptance typed by hand is withdrawn with that reason", async () => {
  const app = await openLetter(browser, server.origin, { bytes: utf8(withdrawn(APPROVED)) });
  try {
    await caretAfter(app.page, '<revisionDesc status="draft">');
    await app.page.keyboard.press("ArrowLeft");
    await app.page.keyboard.press("ArrowLeft");
    for (let i = 0; i < 5; i++) await app.page.keyboard.press("Backspace");
    await app.page.keyboard.type("approved");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(withdrawn(APPROVED))]);
    assert.match(await status(app.page), /Die Abnahme wurde zurückgenommen, weil der Text eine Abnahme angab, die in diesem Editor nicht gegeben worden war/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-04 a file opened as accepted but not well-formed is remembered as accepted, so undoing back to it keeps the acceptance", async () => {
  const opened = typed(APPROVED, " a < b");
  const app = await openLetter(browser, server.origin, { bytes: utf8(opened) });
  try {
    await caretAfter(app.page, "Liebe Frau Meingast! a < b");
    await app.page.keyboard.type(" X");
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    sameWrites(await app.writes(), [utf8(withdrawn(typed(APPROVED, " a < b X")))]);
    await caretAfter(app.page, "Liebe Frau Meingast! a < b X");
    await app.page.keyboard.press("Control+z");
    await app.page.keyboard.press("Control+z");
    assert.equal(await editorText(app), opened);
    await save(app.page, /Gespeichert in|Nicht gespeichert/);
    // The status still shows the first confirmation when the second save starts, so the case waits for its write.
    await app.page.waitForFunction(() => /** @type {any} */ (window).__disk.writes.length === 2, null, { timeout: 15000 });
    const writes = await app.writes();
    sameWrites([writes[writes.length - 1]], [utf8(opened)]);
  } finally {
    await app.close();
  }
});
