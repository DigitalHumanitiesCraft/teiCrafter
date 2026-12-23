// Browser integration tests for the 0.5 core extensions:
// - words.field line about the word with its attribute (initial enable on first opened doc,
//   Enter applies, Escape reverts, clearing removes, one-step undo, empty word)
// - registerpanel.js inline rename, empty-name entry rename to id, guarded save
//   without editor record, and registerPanel.refresh() clearing unsaved status
// - folds.js + apparatus covering-anchor unfolding (including companion
//   apparatus loaded after setText without a selection move)
// - textView.root: "text" displaying and editing front, body and back
// - goTo.includeUnidentified offering and jumping to unidentified passages.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, openLetter, startServer } from "./harness.mjs";
import { caretAt, editorText } from "./scenario.mjs";

const WORDS = join(import.meta.dirname, "..", "editions", "words");
const REGISTER_EDITION = join(import.meta.dirname, "..", "editions", "register");
const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const BOOKS = join(import.meta.dirname, "..", "editions", "books");

const WORDS_EDITION_JS = await readFile(join(WORDS, "edition", "edition.js"), "utf8");
const CODEX_EDITION_JS = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
const BOOKS_EDITION_JS = await readFile(join(BOOKS, "edition", "edition.js"), "utf8");

const REGISTER_LETTER = await readFile(join(REGISTER_EDITION, "data", "brief.xml"), "utf8");
const REGISTER_JSON = await readFile(join(REGISTER_EDITION, "data", "register.json"), "utf8");
const BOOK_XML = await readFile(join(CODEX, "data", "kodex-kommentar.xml"), "utf8");
const APP_XML = await readFile(join(CODEX, "data", "kodex-kommentar.app.xml"), "utf8");

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

test("words.field enables on first opened document, edits on Enter, reverts on Escape, removes when cleared and undoes in one step", { timeout: 60000 }, async () => {
  const server = await startServer(WORDS);
  const editionWithField = WORDS_EDITION_JS.replace(
    'breakInside: { attribute: "break", value: "no" },',
    'breakInside: { attribute: "break", value: "no" },\n    field: { attribute: "lemma", label: "Lemma" },',
  );
  // First <pb/> shares its line with <w> at column 1 so initial jumpTo lands directly on a word.
  const doc = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    "  <teiHeader><fileDesc><titleStmt><title>Probe</title></titleStmt><publicationStmt><p>Test</p></publicationStmt><sourceDesc><p>Test</p></sourceDesc></fileDesc></teiHeader>",
    "  <text><body>",
    '    <p>',
    '<w xml:id="w1" lemma="gehen">ging</w><pb n="1"/> <w xml:id="w2">del<w lemma="de"/></w></p>',
    "  </body></text>",
    "</TEI>",
    "",
  ].join("\n");

  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(doc, "utf8"),
    name: "wordfield.tei.xml",
    expected: [],
    prepare: (context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: editionWithField })),
  });
  try {
    const { page } = app;
    const line = () => page.evaluate(() => [...document.querySelectorAll("#word-now, #word-reading")].map((e) => (e.checkVisibility() ? e.textContent : "")));
    const height = () => page.evaluate(() => [document.querySelector("#editor"), document.querySelector("#word-line")].map((e) => /** @type {Element} */ (e).getBoundingClientRect().height));
    // The line names the word of the first opened document without any manual caret move.
    assert.deepEqual(await line(), ["ging", "Lemma: gehen"]);
    assert.equal(await page.isVisible("#word-field"), false, "the field stands open before anybody asks for it");
    const still = await height();

    // The button opens the field with the value in it.
    await page.click("#word-change");
    assert.equal(await page.inputValue("#word-field-input"), "gehen");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "word-field-input");
    assert.deepEqual(await height(), still, "the open field moves the text");

    // Enter applies the attribute change in one undo step and returns focus to the editor.
    await page.fill("#word-field-input", "laufen");
    await page.press("#word-field-input", "Enter");
    assert.equal(await editorText(page), doc.replace('lemma="gehen"', 'lemma="laufen"'));
    assert.match((await page.locator("#xml-status").innerText()) ?? "", /Lemma auf „laufen“ gesetzt\./);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), true);

    // First Escape reverts unsaved edits keeping focus in the field; second Escape returns focus to the editor.
    assert.deepEqual(await line(), ["ging", "Lemma: laufen"]);
    await page.keyboard.press("F2");
    assert.equal(await page.inputValue("#word-field-input"), "laufen", "F2 does not open the field");
    await page.fill("#word-field-input", "verwerfen");
    await page.press("#word-field-input", "Escape");
    assert.equal(await page.inputValue("#word-field-input"), "laufen");
    assert.equal(await editorText(page), doc.replace('lemma="gehen"', 'lemma="laufen"'));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "word-field-input");
    await page.press("#word-field-input", "Escape");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), true);

    // Leaving the field with typed text writes nothing and says so.
    await page.keyboard.press("F2");
    await page.fill("#word-field-input", "vergessen");
    await page.click("#check-button");
    assert.equal(await page.isVisible("#word-field"), false);
    assert.equal(await editorText(page), doc.replace('lemma="gehen"', 'lemma="laufen"'));
    await page.locator("#editor .cm-content").focus();

    // One undo restores the original attribute value and syncs the line.
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), doc);
    assert.deepEqual(await line(), ["ging", "Lemma: gehen"]);

    // A reading longer than the line is cut and leaves the height as it is.
    await page.keyboard.press("F2");
    await page.fill("#word-field-input", "gehen oder auch laufen ".repeat(12).trim());
    await page.press("#word-field-input", "Enter");
    assert.equal((await height())[1], still[1], "a long reading makes the line higher");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), doc);

    // Clearing the input and pressing Enter removes the attribute; one undo brings it back.
    await page.keyboard.press("F2");
    await page.fill("#word-field-input", "");
    await page.press("#word-field-input", "Enter");
    assert.equal(await editorText(page), doc.replace(' lemma="gehen"', ""));
    assert.match((await page.locator("#xml-status").innerText()) ?? "", /Lemma entfernt\./);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), doc);

    // Collapsed caret inside an empty self-closing <w lemma="de"/> names its value.
    await caretAt(page, '<w lemma="de"/>', 4);
    assert.equal((await line())[1], "Lemma: de");
    // Outside a word the line stays at its height, says so, and F2 opens nothing.
    await caretAt(page, "<publicationStmt>", 3);
    assert.equal(await page.getAttribute("#word-now", "data-none"), "");
    await page.keyboard.press("F2");
    assert.equal(await page.isVisible("#word-field"), false);
    assert.match(await page.locator("#xml-status").innerText(), /Der Cursor steht in keinem Wort\./);
    assert.equal((await height())[1], still[1]);

    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("registerpanel inline rename saves via guarded save without editor record and clears unsaved status", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  // Add an entry whose JSON label is empty so renaming it to its own id is verified as well.
  const regWithEmpty = REGISTER_JSON.replace(
    '      "gnd": ""\n    }\n  ]',
    '      "gnd": ""\n    },\n    {\n      "type": "person",\n      "target": "Ohne_Name",\n      "label": "",\n      "gnd": ""\n    }\n  ]',
  );

  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: (context) =>
      context.addInitScript(
        ({ letter, register }) => {
          const w = /** @type {any} */ (window);
          /** @type {Record<string, { bytes: Uint8Array, mtime: number }>} */
          const files = {
            "brief.xml": { bytes: new TextEncoder().encode(letter), mtime: 1761800000000 },
            "register.json": { bytes: new TextEncoder().encode(register), mtime: 1761800000000 },
          };
          /** @type {{ name: string, text: string }[]} */
          const writes = [];
          /** @type {Map<string, any>} */
          const handles = new Map();
          const handleOf = (/** @type {string} */ name) => {
            if (!handles.has(name)) {
              handles.set(name, {
                kind: "file",
                name,
                queryPermission: async () => "granted",
                requestPermission: async () => "granted",
                getFile: async () => new File([files[name].bytes], name, { lastModified: files[name].mtime }),
                createWritable: async () => {
                  let pending = new Uint8Array();
                  return {
                    write: async (/** @type {any} */ data) => {
                      pending = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
                    },
                    close: async () => {
                      writes.push({ name, text: new TextDecoder().decode(pending) });
                      files[name] = { bytes: pending, mtime: files[name].mtime + 1000 };
                    },
                    abort: async () => {},
                  };
                },
              });
            }
            return handles.get(name);
          };
          w.__disk = { writes };
          w.showOpenFilePicker = async (/** @type {any} */ options) => [handleOf(JSON.stringify(options?.types ?? []).includes(".json") ? "register.json" : "brief.xml")];
        },
        { letter: REGISTER_LETTER, register: regWithEmpty },
      ),
  });
  try {
    const { page } = app;
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("brief.xml"), null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });

    await page.click("#column-register");
    await page.click("#register-open");
    await page.waitForSelector(".register-edit");
    assert.match((await page.textContent("#register-status")) ?? "", /Gelesen aus register\.json des Computers\./);

    // Inline rename of "Anna Muster" via Enter.
    await page.locator(".register-row", { hasText: "Anna Muster" }).locator(".register-edit").click();
    await page.waitForSelector(".register-edit-input");
    await page.fill(".register-edit-input", "Anna Muster-Neu");
    await page.press(".register-edit-input", "Enter");
    await page.waitForFunction(() => /Anna Muster-Neu/.test(document.getElementById("register-list")?.innerText ?? ""));
    assert.match((await page.textContent("#register-status")) ?? "", /mit neuen Einträgen/);
    assert.equal(await page.getAttribute("#tei-save", "data-unsaved"), "");

    // Inline rename of an entry with empty JSON label to its own id is not silently skipped.
    await page.locator(".register-row", { hasText: "Ohne_Name" }).locator(".register-edit").click();
    await page.waitForSelector(".register-edit-input");
    assert.equal(await page.inputValue(".register-edit-input"), "");
    await page.fill(".register-edit-input", "Ohne_Name");
    await page.press(".register-edit-input", "Enter");
    await page.waitForSelector(".register-edit-input", { state: "detached" });

    // Guarded save (no editorRecord, document itself unchanged): writes only register.json and clears unsaved status immediately.
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    const writes = await page.evaluate(() => /** @type {any} */ (window).__disk.writes);
    assert.deepEqual(
      writes.map((/** @type {{ name: string }} */ w) => w.name),
      ["register.json"],
    );
    assert.equal(
      writes[0].text,
      regWithEmpty.replace('"label": "Anna Muster"', '"label": "Anna Muster-Neu"').replace('"label": ""', '"label": "Ohne_Name"'),
    );
    assert.equal(await page.getAttribute("#tei-save", "data-unsaved"), null);
    await page.waitForFunction(() => /^Gelesen aus register\.json des Computers\.$/.test(document.getElementById("register-status")?.textContent?.trim() ?? ""));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("folds unfold covering companion apparatus anchors and react when companions load after setText", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const codexWithFolds = CODEX_EDITION_JS.replace(
    'storageKey: "teicrafter-codex",',
    'storageKey: "teicrafter-codex",\n  xmlView: { fold: ["xml:id", "facs"] },',
  );

  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: codexWithFolds }));
      await context.addInitScript(
        ({ files }) => {
          const w = /** @type {any} */ (window);
          sessionStorage.setItem("teicrafter-codex:pseudonym-declined", "1");
          const handles = Object.entries(files).map(([name, text]) => ({
            kind: "file",
            name,
            isSameEntry: async (/** @type {any} */ other) => other?.name === name,
            queryPermission: async () => "granted",
            requestPermission: async () => "granted",
            getFile: async () => new File([new TextEncoder().encode(text)], name, { lastModified: 1761800000000 }),
          }));
          w.showOpenFilePicker = async () => handles;
        },
        { files: { "kodex-kommentar.xml": BOOK_XML, "kodex-kommentar.app.xml": APP_XML } },
      );
    },
  });
  try {
    const { page } = app;
    await page.click("#start-open");
    await page.waitForFunction(() => !document.getElementById("file-switch")?.hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });

    const foldTitles = () => page.locator("#editor .cm-fold-ids").evaluateAll((els) => els.map((el) => el.getAttribute("title") ?? ""));

    // Caret outside any apparatus range: start_3 and end_3 are folded.
    await caretAt(page, "Danach folgt", 3);
    let titles = await foldTitles();
    assert.ok(titles.some((t) => t.includes("start_3")), `expected start_3 folded, got ${JSON.stringify(titles)}`);
    assert.ok(titles.some((t) => t.includes("end_3")), `expected end_3 folded, got ${JSON.stringify(titles)}`);

    // Caret inside "zweimal" (covered by #start_3..#end_3 in companion apparatus): covering anchors unfold.
    await caretAt(page, "zweimal", 2);
    titles = await foldTitles();
    assert.ok(!titles.some((t) => t.includes("start_3")), `expected start_3 unfolded, got ${JSON.stringify(titles)}`);
    assert.ok(!titles.some((t) => t.includes("end_3")), `expected end_3 unfolded, got ${JSON.stringify(titles)}`);

    // Removing companions without moving selection immediately refolds start_3/end_3; reloading companions immediately unfolds them again.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { loadCompanions } = await import("./core/js/companions.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      view.dispatch(loadCompanions([]));
    });
    titles = await foldTitles();
    assert.ok(titles.some((t) => t.includes("start_3")), `expected start_3 refolded without companion, got ${JSON.stringify(titles)}`);
    assert.ok(titles.some((t) => t.includes("end_3")), `expected end_3 refolded without companion, got ${JSON.stringify(titles)}`);

    await page.evaluate(async (appXml) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { companionOf, loadCompanions } = await import("./core/js/companions.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      view.dispatch(loadCompanions([companionOf({ name: "kodex-kommentar.app.xml", role: "Apparat", text: appXml })]));
    }, APP_XML);
    titles = await foldTitles();
    assert.ok(!titles.some((t) => t.includes("start_3")), `expected start_3 unfolded after companion reload, got ${JSON.stringify(titles)}`);
    assert.ok(!titles.some((t) => t.includes("end_3")), `expected end_3 unfolded after companion reload, got ${JSON.stringify(titles)}`);

    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("textView.root text shows and edits front, body and back in the text view", { timeout: 60000 }, async () => {
  const server = await startServer(BOOKS);
  const textRootEdition = BOOKS_EDITION_JS.replace(
    'storageKey: "teicrafter-books",',
    'storageKey: "teicrafter-books",\n  textView: { root: "text" },',
  );
  const doc = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    "  <teiHeader><fileDesc><titleStmt><title>Geheimer Titel</title></titleStmt><publicationStmt><p>Test</p></publicationStmt><sourceDesc><p>Test</p></sourceDesc></fileDesc></teiHeader>",
    "  <text>",
    "    <front><div xml:id=\"d1\"><p>Vorwort</p></div></front>",
    "    <body><div xml:id=\"d2\"><p>Haupttext</p></div></body>",
    "    <back><div xml:id=\"d3\"><p>Nachwort</p></div></back>",
    "  </text>",
    "</TEI>",
    "",
  ].join("\n");

  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(doc, "utf8"),
    name: "frontback.tei.xml",
    expected: [],
    prepare: (context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: textRootEdition })),
  });
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("view-text")?.getAttribute("aria-pressed") === "true");

    const shown = await page.locator("#editor .cm-content").innerText();
    assert.ok(shown.includes("Vorwort"));
    assert.ok(shown.includes("Haupttext"));
    assert.ok(shown.includes("Nachwort"));
    assert.ok(!shown.includes("Geheimer Titel"), "teiHeader stays hidden");
    assert.equal(await page.locator("#editor .tv-mark").count(), 0, "front, body and back are not drawn as marks");

    await caretAt(page, "Vorwort", "Vorwort".length);
    await page.keyboard.type(" A");
    await caretAt(page, "Haupttext", "Haupttext".length);
    await page.keyboard.type(" B");
    await caretAt(page, "Nachwort", "Nachwort".length);
    await page.keyboard.type(" C");

    assert.equal(
      await editorText(page),
      doc.replace("Vorwort", "Vorwort A").replace("Haupttext", "Haupttext B").replace("Nachwort", "Nachwort C"),
    );
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("goTo.includeUnidentified offers and jumps to an unidentified passage element by line number", { timeout: 60000 }, async () => {
  const server = await startServer(BOOKS);
  const goToEdition = BOOKS_EDITION_JS.replace(
    'label: "Vers",',
    'label: "Vers",\n    includeUnidentified: true,',
  );
  const doc = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    "  <teiHeader><fileDesc><titleStmt><title>Verse</title></titleStmt><publicationStmt><p>Test</p></publicationStmt><sourceDesc><p>Test</p></sourceDesc></fileDesc></teiHeader>",
    "  <text><body>",
    '    <div xml:id="b1">',
    '      <l xml:id="Anf.1.1">Erster Vers</l>',
    "      <l>Vers ohne Kennung</l>",
    '      <l xml:id="Anf.1.2">Zweiter Vers</l>',
    "    </div>",
    "  </body></text>",
    "</TEI>",
    "",
  ].join("\n");

  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(doc, "utf8"),
    name: "goto-unidentified.tei.xml",
    expected: [],
    prepare: (context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: goToEdition })),
  });
  try {
    const { page } = app;
    await page.focus("#goto-input");
    const options = await page.$$eval("#goto-list option", (els) => els.map((o) => /** @type {HTMLOptionElement} */ (o).value));
    assert.deepEqual(options, ["Anf.1.1", "Zeile 7", "Anf.1.2"]);

    await page.fill("#goto-input", "Zeile 7");
    await page.press("#goto-input", "Enter");

    const atCaret = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const head = state.selection.main.head;
      return state.sliceDoc(head, state.doc.lineAt(head).to);
    });
    assert.ok(atCaret.startsWith("Vers ohne Kennung"), `expected caret at unidentified verse, got: ${atCaret}`);
    assert.equal(await page.locator("#xml-status").innerText(), "Vers, Zeile 7.");
    assert.equal(await editorText(page), doc, "jumping writes nothing");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
