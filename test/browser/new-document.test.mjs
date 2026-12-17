// A new document from the template of the edition, empty or made from a
// plain text file (TC-NFR-03, TC-SAV-02): the form, the escaped title, the
// caret in the empty paragraph of both views, the first save that asks for a
// place and writes exactly the text of the editor, the question before the
// open document is replaced, the placeholders as open work, and a text file
// that is dropped or chosen and never written to.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { LETTER, LETTER_MANIFEST, launch, openEditor, openLetter, sameWrites, save, saveState, startServer, status } from "./harness.mjs";
import { DEFAULT } from "../serve.mjs";

/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let plain;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  szd = await startServer();
  plain = await startServer(DEFAULT);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await szd?.close();
  await plain?.close();
});

/** The editor of the default edition, which takes the template of the core, with the view the person chose last. @param {{ view?: string }} [options] */
const openPlain = ({ view = "" } = {}) =>
  openEditor(browser, plain.origin, {
    expected: [],
    prepare: async (context) => {
      if (view) await context.addInitScript((v) => localStorage.setItem("teicrafter:view", v), view);
    },
  });

/** Asks for a new document, by the start page or by the document dialog. @param {import("playwright").Page} page */
async function askNew(page) {
  await page.click((await page.isVisible("#start-new")) ? "#start-new" : "#docs-button");
  if (await page.isVisible("#docs-dialog")) await page.click("#new-doc");
}

/** Asks for a new document and waits until the form shows. @param {import("playwright").Page} page */
async function openForm(page) {
  await askNew(page);
  await page.waitForSelector("#new-dialog[open]");
}

/** Waits until the bar names the new document. @param {import("playwright").Page} page @param {string} name */
const named = (page, name) => page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), name, { timeout: 8000 });

/** The text and the caret of the editor, the caret as an offset of the text. @param {import("playwright").Page} page */
const textAndCaret = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return { text: /** @type {string} */ (state.sliceDoc()), caret: /** @type {number} */ (state.sliceDoc(0, state.selection.main.head).length) };
  });

/**
 * Drops files on the window, as a browser hands a file dragged from the desktop.
 * @param {import("playwright").Page} page @param {{ name: string, bytes: Buffer, type?: string }[]} files
 */
async function drop(page, files) {
  const dataTransfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    return dt;
  }, files.map((f) => ({ name: f.name, type: f.type ?? "text/plain", b64: f.bytes.toString("base64") })));
  for (const type of ["dragenter", "dragover", "drop"]) await page.dispatchEvent("body", type, { dataTransfer });
}

/** The document the template of the core makes for this title, written out by hand from core/templates/tei.xml. @param {string} title escaped as XML text @param {string} body */
const coreDocument = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>${title}</title>
      </titleStmt>
      <publicationStmt>
        <p>Angaben zur Veröffentlichung fehlen noch.</p>
      </publicationStmt>
      <sourceDesc>
        <p>Beschreibung der Quelle fehlt noch.</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
${body}
    </body>
  </text>
</TEI>
`;

const HOSTILE_TITLE = `Brief "A & B" <an> 'C'`;
const EMPTY = coreDocument(`Brief "A &amp; B" &lt;an&gt; 'C'`, "      <p></p>");

test("TC-NFR-03 a new document from the template of the core: escaped title, proposed file name, caret in the empty paragraph, and the first save asks for the place and writes exactly the text", async () => {
  const app = await openPlain();
  try {
    await openForm(app.page);
    await app.page.keyboard.type(HOSTILE_TITLE);
    assert.equal(await app.page.inputValue("#new-field-file"), `Brief-A-&-B-an-'C'.tei.xml`);
    await app.page.fill("#new-field-file", "brief.tei.xml");
    await app.page.keyboard.press("Enter");
    await named(app.page, "brief.tei.xml");
    const made = await textAndCaret(app.page);
    assert.equal(made.text, EMPTY);
    assert.equal(made.caret, EMPTY.indexOf("<p></p>") + 3, "the caret is not in the empty paragraph");
    assert.equal(await saveState(app.page), "Neu, noch nicht gespeichert");
    assert.match(await status(app.page), /^Neues Dokument brief\.tei\.xml angelegt\./);
    // The placeholders of the header are open work, so the document is not ready for acceptance.
    await app.page.waitForFunction(() => /2 offene Stellen/.test(document.getElementById("work-button")?.textContent ?? ""), null, { timeout: 10000 });
    // F8 goes to the first placeholder, in the header, and comes back to the paragraph with a click.
    await app.page.keyboard.press("F8");
    const spot = await app.page.evaluate(() => getSelection()?.toString());
    assert.equal(spot, "Angaben zur Veröffentlichung fehlen noch.");
    await app.page.evaluate(async (at) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      view.dispatch({ selection: { anchor: at } });
      view.focus();
    }, made.caret);
    // Typed character by character in the XML view.
    await app.page.keyboard.type("Erste Zeile");
    assert.equal(await app.text(), EMPTY.replace("<p></p>", "<p>Erste Zeile</p>"));
    // The first save goes through the save picker with the proposed name, and no file was written before it.
    await app.page.evaluate(() => {
      const w = /** @type {any} */ (window);
      const pick = w.showSaveFilePicker;
      w.__picked = [];
      w.showSaveFilePicker = (/** @type {any} */ options) => (w.__picked.push(options.suggestedName), pick(options));
    });
    assert.equal((await app.writes()).length, 0);
    const before = await app.text();
    await save(app.page, /^Gespeichert in/);
    assert.deepEqual(await app.page.evaluate(() => /** @type {any} */ (window).__picked), ["brief.tei.xml"]);
    sameWrites(await app.writes(), [Buffer.from(before, "utf8")]);
    assert.equal(await saveState(app.page), "");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 typing into the empty paragraph of a new document works in the text view", async () => {
  const app = await openPlain({ view: "text" });
  try {
    await openForm(app.page);
    await app.page.keyboard.type("Neu");
    await app.page.keyboard.press("Enter");
    await named(app.page, "Neu.tei.xml");
    await app.page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text", null, { timeout: 10000 });
    await app.page.keyboard.type("Hallo, Welt");
    assert.equal(await app.text(), coreDocument("Neu", "      <p>Hallo, Welt</p>"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 cancelling keeps the open document, and replacing an edited one asks first", async () => {
  const app = await openLetter(browser, szd.origin);
  try {
    await app.page.click(".cm-content");
    await app.page.keyboard.press("Control+End");
    await app.page.keyboard.type("x");
    const edited = await app.text();
    await askNew(app.page);
    // The open document is edited, so the question comes before the form; dismissing it keeps everything.
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 });
    await app.page.keyboard.press("Escape");
    assert.equal(await app.page.isVisible("#new-dialog"), false);
    assert.equal(await app.text(), edited);
    // Agreed, then the form is cancelled: still nothing replaced.
    await askNew(app.page);
    await app.page.click("#ask-actions button[value='discard']");
    await app.page.waitForSelector("#new-dialog[open]");
    await app.page.fill("#new-field-title", "Verworfen");
    await app.page.click("#new-cancel");
    assert.equal(await app.text(), edited);
    assert.equal(await saveState(app.page), "Ungespeicherte Änderungen");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 a new document is never discarded without the question, also before its first edit", async () => {
  const app = await openPlain();
  try {
    await openForm(app.page);
    await app.page.keyboard.type("Ein Titel");
    await app.page.keyboard.press("Enter");
    await named(app.page, "Ein-Titel.tei.xml");
    await askNew(app.page);
    await app.page.waitForSelector("#ask-dialog[open]", { timeout: 5000 });
    assert.match(await app.page.locator("#ask-text").textContent() ?? "", /neu angelegt und noch in keiner Datei gespeichert/);
    await app.page.keyboard.press("Escape");
    assert.match(await app.text(), /<title>Ein Titel<\/title>/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-02 the SZD template takes its fields, refuses a wrong object id, and a first save without an edit writes no editor record", async () => {
  const expected = [LETTER_MANIFEST, "https://gams.uni-graz.at/o:szd.9999/sdef:IIIF/getManifest"];
  const app = await openEditor(browser, szd.origin, { expected, code: "E01" });
  try {
    await openForm(app.page);
    // The hint of a field describes it and is no part of its name.
    assert.equal(await app.page.getByLabel("Objekt-ID", { exact: true }).getAttribute("id"), "new-field-objectId");
    assert.match((await app.page.locator("#new-field-objectId").getAttribute("aria-describedby")) ?? "", /new-field-objectId-hint/);
    await app.page.keyboard.type("Brief an A");
    await app.page.fill("#new-field-objectId", "o:szd.9999");
    await app.page.click("#new-create");
    assert.match(await app.page.locator("#new-error").textContent() ?? "", /Objekt-ID hat nicht die erwartete Form: In der Form o_szd\.1234/);
    assert.ok(await app.page.isVisible("#new-dialog"), "the form closed on a wrong value");
    await app.page.fill("#new-field-objectId", "o_szd.9999");
    await app.page.click("#new-create");
    await named(app.page, "Brief-an-A.tei.xml");
    const text = await app.text();
    assert.match(text, /<idno type="objectId">o_szd\.9999<\/idno>/);
    assert.match(text, /<div type="document" n="o_szd\.9999">\n {8}<p><\/p>\n {6}<\/div>/);
    // The shelfmark stayed empty, so its placeholder stands and counts as open work beside the publication.
    assert.match(text, /<idno type="shelfmark">Signatur fehlt noch\.<\/idno>/);
    await app.page.waitForFunction(() => /2 offene Stellen/.test(document.getElementById("work-button")?.textContent ?? ""), null, { timeout: 10000 });
    await save(app.page, /^Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(text, "utf8")]);
    assert.doesNotMatch(text, /respStmt|<change/);
    // The edition has a document list built in advance, which does not know the new document.
    assert.match(await status(app.page), /In der Dokumentliste erscheint es erst, wenn es im Datenordner der Edition liegt und deren Index neu erstellt ist\./);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** A text file with CRLF, markup characters, a CDATA end, references, a page marker inside a paragraph and a form feed between paragraphs. */
const TEXT = ["Liebe Frau Meingast!", "", "A & B <p>x</p> ]]> &amp; \"q\"", "noch eine Zeile", "[Seite 2]", "weiter", "", "\f", "", "Ihr S."].join("\r\n");
const TEXT_BODY = [
  '      <pb n="1"/>',
  "      <p>",
  "        <lb/>Liebe Frau Meingast!",
  "      </p>",
  "      <p>",
  '        <lb/>A &amp; B &lt;p&gt;x&lt;/p&gt; ]]&gt; &amp;amp; "q"',
  "        <lb/>noch eine Zeile",
  '        <pb n="2"/>',
  "        <lb/>weiter",
  "      </p>",
  '      <pb n="3"/>',
  "      <p>",
  "        <lb/>Ihr S.",
  "      </p>",
].join("\n");

test("TC-NFR-03 a dropped text file becomes a new document by fixed rules, with what was found named in the form and kept after the checks", async () => {
  const app = await openPlain();
  try {
    await drop(app.page, [{ name: "brief.txt", bytes: Buffer.from(TEXT, "utf8") }]);
    await app.page.waitForSelector("#new-dialog[open]");
    assert.equal(await app.page.locator("#new-source").textContent(), "Aus brief.txt: 3 Seiten, 3 Absätze, 5 Zeilen. Jede Zeile wird unverändert übernommen, die Textdatei selbst nicht verändert.");
    assert.equal(await app.page.inputValue("#new-field-title"), "brief");
    assert.equal(await app.page.inputValue("#new-field-file"), "brief.tei.xml");
    await app.page.click("#new-create");
    await named(app.page, "brief.tei.xml");
    assert.equal(await app.text(), coreDocument("brief", TEXT_BODY));
    // The checks of the new text answer after the message and keep it.
    await app.page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 10000 });
    assert.match(await status(app.page), /^Neues Dokument brief\.tei\.xml aus brief\.txt: 3 Seiten, 3 Absätze, 5 Zeilen\./);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 a chosen text file is never written to: the first save asks for a new place", async () => {
  const app = await openEditor(browser, plain.origin, { expected: [], bytes: Buffer.from("Eine Zeile.\n", "utf8"), name: "notiz.txt" });
  try {
    await app.page.evaluate(() => {
      const w = /** @type {any} */ (window);
      const pick = w.showSaveFilePicker;
      w.__picked = 0;
      w.showSaveFilePicker = (/** @type {any} */ options) => (w.__picked++, pick(options));
    });
    await app.page.click("#start-open");
    await app.page.waitForSelector("#new-dialog[open]");
    await app.page.click("#new-create");
    await named(app.page, "notiz.tei.xml");
    const text = await app.text();
    await save(app.page, /^Gespeichert in/);
    assert.equal(await app.page.evaluate(() => /** @type {any} */ (window).__picked), 1, "the save did not ask for a place");
    sameWrites(await app.writes(), [Buffer.from(text, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 a text file that is not UTF-8, empty or holds a control character is refused with the reason, and the open document stays", async () => {
  const app = await openLetter(browser, szd.origin);
  try {
    const cases = [
      { bytes: Buffer.from([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]), reason: /^Nicht geöffnet: alt\.txt ist kein gültiges UTF-8/ },
      { bytes: Buffer.from("\n \n", "utf8"), reason: /^alt\.txt nicht übernommen: Die Datei enthält keinen Text\./ },
      { bytes: Buffer.from("gut\nab\u0007c", "utf8"), reason: /^alt\.txt nicht übernommen: Zeile 2 enthält das Zeichen U\+0007/ },
    ];
    for (const { bytes, reason } of cases) {
      await drop(app.page, [{ name: "alt.txt", bytes }]);
      await app.page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.innerText ?? ""), reason.source, { timeout: 5000 });
      assert.equal(await app.page.isVisible("#new-dialog"), false);
      assert.equal(await app.text(), LETTER.toString("utf8"));
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("an edition that switches new documents off shows no way to them and opens no text file", async () => {
  const app = await openEditor(browser, plain.origin, {
    expected: [],
    prepare: (context) => context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: 'export default { language: "de", name: "TEI", newDocument: false };\n' })),
  });
  try {
    assert.ok(await app.page.isHidden("#start-new"));
    assert.equal(await app.page.locator("#start .new-only").first().isHidden(), true);
    assert.equal(await app.page.getAttribute("#tei-file", "accept"), ".xml,application/xml,text/xml");
    await drop(app.page, [{ name: "brief.txt", bytes: Buffer.from("Text", "utf8") }]);
    // No document is open, so the reason stands on the start page.
    await app.page.waitForFunction(() => /Nicht geöffnet/.test(document.getElementById("start-note")?.innerText ?? ""));
    assert.match(await app.page.locator("#start-note").innerText(), /hat nicht die Endung \.xml\./);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
