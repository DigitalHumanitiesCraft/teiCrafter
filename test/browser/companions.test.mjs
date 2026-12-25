// TC-EDT-15, TC-SAV-08, TC-VAL-07 and TC-FAC-03 with companion documents: the
// trial edition under test/editions/codex names the roles of companion files,
// and its book file kodex-buch.xml names a facsimile and an apparatus through
// xi:include. The book opens with both in one editor state, shows each beside
// the XML view, takes an edit of a companion back with the undo of the
// document, checks its pointers against the zones of the facsimile, validates
// with the companions in place, shows the page images the facsimile names,
// and saves only the files whose text changed, none before every one is
// settled. The edition under test/editions/images, which leaves the slot out,
// opens the same book as one file. The image service is a stand-in on the
// browser context, as in image-service.test.mjs.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { FONTS, launch, openEditor, press, startServer, WIDE_FONT } from "./harness.mjs";
import { caretAt, selection, selectText } from "./scenario.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");
const DATA = join(CODEX, "data");
const BOOK = await readFile(join(DATA, "kodex-buch.xml"), "utf8");
const FACS = await readFile(join(DATA, "kodex-buch.facs.xml"), "utf8");
const APP = await readFile(join(DATA, "kodex-buch.app.xml"), "utf8");
const PAGE_IMAGE = await readFile(new URL("../../docs/core/vendor/openseadragon/images/home_rest.png", import.meta.url));

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/** A stand-in of the IIIF image service of the codex edition, as in image-service.test.mjs. @param {import("playwright").BrowserContext} context */
async function imageService(context) {
  await context.route("https://iiif.example.org/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/info.json")) {
      const id = url.replace(/\/info\.json$/, "");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ "@context": "http://iiif.io/api/image/2/context.json", "@id": id, protocol: "http://iiif.io/api/image", width: 64, height: 64, sizes: [{ width: 64, height: 64 }], profile: ["http://iiif.io/api/image/2/level0.json"] }),
      });
    }
    return route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PAGE_IMAGE });
  });
}

/**
 * A folder of files behind the pickers. The open dialog returns the three
 * files of the book as a person choosing them together would, the save
 * dialog a file of the folder by the name `saveAs` gives, and the folder
 * dialog the folder, which resolves a file it holds. Each write is recorded
 * with the name of its file. Switches on `window.__files` stand for what a
 * real disk and browser show: `refused` names files whose write permission
 * the person refuses, `failing` files whose write fails, `hanging` files
 * whose closing never ends, and `tamper` writes a file as another program
 * would. `code` is the editor code the browser remembers for the codex
 * edition; without one the person has declined one for the session.
 * @param {import("playwright").BrowserContext} context
 * @param {{ files?: Record<string, string>, code?: string, saveAs?: string }} [options]
 */
async function folder(context, { files = { "kodex-buch.xml": BOOK, "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP }, code = "", saveAs = "" } = {}) {
  await context.addInitScript(
    ({ files, code, saveAs, book }) => {
      const w = /** @type {any} */ (window);
      if (code) localStorage.setItem("teicrafter-codex:pseudonym", code);
      else sessionStorage.setItem("teicrafter-codex:pseudonym-declined", "1");
      /** @type {Record<string, { bytes: Uint8Array, mtime: number }>} */
      const disk = {};
      /** @type {{ name: string, text: string }[]} */
      const writes = [];
      const control = { writes, refused: /** @type {string[]} */ ([]), failing: /** @type {string[]} */ ([]), hanging: /** @type {string[]} */ ([]) };
      for (const [name, text] of Object.entries(files)) disk[name] = { bytes: new TextEncoder().encode(text), mtime: 1761800000000 };
      /** @type {Map<string, any>} */
      const handles = new Map();
      const handleOf = (/** @type {string} */ name) => {
        if (handles.has(name)) return handles.get(name);
        const h = {
          kind: "file",
          name,
          isSameEntry: async (/** @type {any} */ other) => other?.name === name,
          queryPermission: async () => (control.refused.includes(name) ? "prompt" : "granted"),
          requestPermission: async () => (control.refused.includes(name) ? "denied" : "granted"),
          getFile: async () => {
            if (!disk[name]) throw new DOMException("missing", "NotFoundError");
            return new File([disk[name].bytes], name, { lastModified: disk[name].mtime });
          },
          createWritable: async () => {
            let pending = new Uint8Array();
            return {
              write: async (/** @type {any} */ data) => {
                if (control.failing.includes(name)) throw new DOMException("The disk refused the write.", "NoModificationAllowedError");
                pending = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
              },
              close: async () => {
                if (control.hanging.includes(name)) await new Promise(() => {});
                writes.push({ name, text: new TextDecoder().decode(pending) });
                disk[name] = { bytes: pending, mtime: (disk[name]?.mtime ?? 1761800000000) + 1000 };
              },
              abort: async () => {},
            };
          },
        };
        handles.set(name, h);
        return h;
      };
      const dir = {
        kind: "directory",
        name: "Buch",
        getFileHandle: async (/** @type {string} */ name, /** @type {any} */ options) => {
          if (!disk[name] && !options?.create) throw new DOMException("missing", "NotFoundError");
          return handleOf(name);
        },
        resolve: async (/** @type {any} */ h) => (handles.get(h?.name) === h ? [h.name] : null),
      };
      Object.assign(control, {
        tamper: (/** @type {string} */ name, /** @type {string} */ text) => (disk[name] = { bytes: new TextEncoder().encode(text), mtime: disk[name].mtime + 5000 }),
        text: (/** @type {string} */ name) => (disk[name] ? new TextDecoder().decode(disk[name].bytes) : undefined),
      });
      w.__files = control;
      w.showOpenFilePicker = async () => Object.keys(files).filter((n) => n.startsWith(book)).map(handleOf);
      w.showSaveFilePicker = async () => handleOf(saveAs);
      w.showDirectoryPicker = async () => dir;
    },
    { files, code, saveAs, book: Object.keys(files)[0].replace(/\.xml$/, "") },
  );
}

/** The person has declined an editor code for the session of the codex edition. @param {import("playwright").BrowserContext} context */
const declined = (context) => context.addInitScript(() => sessionStorage.setItem("teicrafter-codex:pseudonym-declined", "1"));

/** Opens the book through the open dialog and waits for its companions and its check. @param {import("playwright").Page} page */
async function openBook(page) {
  await page.click("#start-open");
  await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("kodex-buch.xml"), null, { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
  await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
}
/** The names of the files written so far, in order. @param {import("playwright").Page} page */
const writesOf = (page) => page.evaluate(() => /** @type {any} */ (window).__files.writes.map((/** @type {{ name: string }} */ w) => w.name));
/** The text last written to a file. @param {import("playwright").Page} page @param {string} name */
const writtenTo = (page, name) => page.evaluate((n) => /** @type {any} */ (window).__files.writes.findLast((/** @type {{ name: string }} */ w) => w.name === n)?.text, name);
/** Sets a switch of the disk. @param {import("playwright").Page} page @param {string} key @param {string[]} names */
const diskSwitch = (page, key, names) => page.evaluate(({ key, names }) => (/** @type {any} */ (window).__files[key] = names), { key, names });

/** @param {import("playwright").Page} page @param {RegExp} pattern */
const statusShows = async (page, pattern) => {
  try {
    await page.waitForFunction((source) => new RegExp(source).test(document.getElementById("xml-status")?.textContent ?? ""), pattern.source, { timeout: 15000 });
  } catch (err) {
    throw new Error(`${pattern} not in the status: ${await page.textContent("#xml-status")}`, { cause: err });
  }
};
/** The names on the file switch. @param {import("playwright").Page} page */
const switchNames = (page) => page.locator("#file-switch button .menu-note").allTextContents();

for (const [font, wide] of FONTS) test(`the bar of the text stays one row at 1366 and 1280 pixels in all three views with the file menu, a passage field, the buttons of the apparatus and of the signs and the counted view, with ${font}`, async () => {
  const server = await startServer(CODEX);
  const own = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
  const body = own.replace("export default {", 'export default {\n  goTo: { element: "w", attribute: "xml:id", label: "Stelle" },\n  numbering: { label: "Verse", within: { element: "div" }, levels: [{ element: "l", label: "Vers" }] },\n  insertions: { groups: [{ label: "Buchstaben", signs: [{ sign: "ſ", label: "langes s" }] }] },');
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    device: { viewport: { width: 1366, height: 768 } },
    prepare: async (context) => {
      await imageService(context);
      await context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body }));
    },
  });
  const { page } = app;
  try {
    if (wide) await page.addStyleTag({ content: WIDE_FONT });
    await page.waitForSelector("#file-button");
    for (const id of ["goto-input", "apparatus-button", "check-button", "view-button", "view-numbering"]) assert.ok(await page.isVisible(`#${id}`), `${id} does not show`);
    for (const width of [1366, 1280]) {
      await page.setViewportSize({ width, height: 768 });
      for (const view of ["#view-text", "#view-numbering", "#view-xml"]) {
        await page.click(view);
        await page.waitForTimeout(150);
        const { height, over, sign } = await page.locator(".pane-text > .toolbar").evaluate((e) => ({
          height: e.getBoundingClientRect().height,
          over: Math.max(...[...e.querySelectorAll("button, input")].filter((c) => c.checkVisibility()).map((c) => c.getBoundingClientRect().right)) - e.getBoundingClientRect().right,
          sign: document.getElementById("palette-button")?.checkVisibility(),
        }));
        assert.ok(height < 45 && over <= 0, `at ${width} px in ${view} the bar is ${height} px high and passes its edge by ${over} px`);
        // The menu of files takes the room of the button in the XML view.
        assert.equal(sign, view !== "#view-xml", view);
      }
    }
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-15 companion choices belong to XML only", async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], prepare: imageService });
  const { page } = app;
  try {
    await page.waitForSelector("#file-button");
    await selectText(page, "zweite");
    const word = await selection(page);
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    assert.ok(await page.isVisible("#companion-editor"));
    await page.click("#view-text");
    await page.waitForSelector('#workspace[data-view="text"]');
    assert.ok(await page.isVisible("#editor"));
    assert.ok(await page.isHidden("#companion-editor"));
    assert.ok(await page.isHidden("#file-button"));
    assert.deepEqual(await selection(page), word);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.click("#view-xml");
    await page.waitForSelector("#file-button");
    assert.ok(await page.isVisible("#editor"));
    assert.deepEqual(await selection(page), word);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});
/** The text of the companion shown, as its view holds it. @param {import("playwright").Page} page */
const companionShown = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    return /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#companion-editor .cm-editor"))))?.state.sliceDoc();
  });

/** The text of the document as the editor holds it. @param {import("playwright").Page} page */
const documentText = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    return /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))))?.state.sliceDoc();
  });

/**
 * Double-clicks a word in a view, the document's or the companion's, so the
 * word is selected as a person selects it.
 * @param {import("playwright").Page} page @param {string} selector @param {string} word
 */
async function selectWord(page, selector, word) {
  const at = await page.evaluate(
    async ({ selector, word }) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(`${selector} .cm-editor`))));
      const pos = view.state.sliceDoc().indexOf(word) + 2;
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const box = view.coordsAtPos(pos);
      return { x: box.left + 1, y: (box.top + box.bottom) / 2 };
    },
    { selector, word },
  );
  await page.mouse.dblclick(at.x, at.y);
}

test("TC-EDT-15 TC-VAL-07 TC-FAC-03 a book file opens with its companions in one state: shown beside the XML view, undone with the document, its pointers checked against the facsimile and validated with the companions in place", { timeout: 90000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], prepare: imageService });
  const { page } = app;
  try {
    await page.waitForFunction(() => !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
    assert.deepEqual(await switchNames(page), ["kodex-buch.xml", "kodex-buch.facs.xml", "kodex-buch.app.xml"]);
    // The page break names a surface of the facsimile companion, whose image the service shows.
    await page.waitForFunction(() => /Seite 1v, Bild 00000010\.jpg/.test(document.getElementById("viewer")?.getAttribute("aria-label") ?? ""), null, { timeout: 15000 });
    // Every pointer the edition places outside resolves among the zones of the companion, so none is reported or left not checked.
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    const before = await page.textContent("#xml-status");
    assert.doesNotMatch(before ?? "", /nicht geprüft|Zone für/, before ?? "");

    // Validation reads the book with its companions in place; the xi:include alone is no element of TEI All. So do the project rules.
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("valid-label")?.textContent === "TEI-konform", null, { timeout: 60000 });
    await statusShows(page, /Projektregeln: nichts gefunden\./);

    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    assert.ok(await page.isVisible("#companion-editor"), "the companion is shown");
    assert.ok(await page.isHidden("#editor"), "the document gives way to it");
    assert.equal(await companionShown(page), FACS);
    await selectWord(page, "#companion-editor", "line_10_2");
    await page.keyboard.type("line_10_9");
    assert.match(await companionShown(page), /xml:id="line_10_9"/);
    await page.waitForFunction(() => /Ungespeichert/.test(document.getElementById("save-state")?.textContent ?? ""), null, { timeout: 5000 });
    // The pointer of the book now names no zone of the facsimile, and the check says so as open work.
    await statusShows(page, /Keine eindeutige Faksimilefläche oder Zone für #line_10_2/);

    // Undo in the view of the companion takes the typing back through the history of the document, as one step.
    await page.keyboard.press("Control+z");
    assert.equal(await companionShown(page), FACS);
    await page.waitForFunction(() => (document.getElementById("save-state")?.textContent ?? "") === "", null, { timeout: 5000 });
    await page.waitForFunction(() => !/Zone für/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    // A project rule that fails in a companion names its file and line there.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#companion-editor .cm-editor"))));
      const text = view.state.sliceDoc();
      const attribute = ' points="10,10 90,10 90,20 10,20"';
      const at = text.indexOf(attribute, text.indexOf("line_11_1"));
      view.dispatch({ changes: { from: at, to: at + attribute.length }, userEvent: "delete" });
    });
    await page.click("#check-button");
    await statusShows(page, /Regel zone-points: kodex-buch\.facs\.xml, Zeile 10: The zone line_11_1 has no points\./);
    await page.focus("#companion-editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.equal(await companionShown(page), FACS);

    // A step that leads to a place of the document shows the document: a page of the facsimile, and the next open spot.
    await page.click("#page-next");
    await page.waitForFunction(() => !(/** @type {HTMLElement} */ (document.getElementById("editor")).hidden), null, { timeout: 5000 });
    assert.ok(await page.isHidden("#companion-editor"));
    await selectWord(page, "#editor", "zweite");
    await page.keyboard.type("[?]");
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    assert.ok(await page.isHidden("#editor"));
    await page.waitForFunction(() => document.getElementById("work-count")?.textContent === "1", null, { timeout: 15000 });
    await page.click("#work-button");
    await page.waitForFunction(() => !(/** @type {HTMLElement} */ (document.getElementById("editor")).hidden), null, { timeout: 5000 });
    const selected = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const { from, to } = view.state.selection.main;
      return view.state.sliceDoc(from, to);
    });
    assert.equal(selected, "[?]");
    await page.keyboard.press("Escape");

    // A companion that is not well-formed is named with its file.
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await selectWord(page, "#companion-editor", "surface");
    await page.keyboard.type("<");
    await statusShows(page, /kodex-buch\.facs\.xml, Zeile 3: nicht wohlgeformt/);

    await press(page, '#file-switch button[data-file=""]');
    assert.ok(await page.isVisible("#editor"));
    assert.ok(await page.isHidden("#companion-editor"));
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-08 a save writes only the files whose text changed, the document last, and nothing before every file is settled", { timeout: 90000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: async (context) => (await imageService(context), await folder(context)) });
  const { page } = app;
  const writes = () => writesOf(page);
  const written = (/** @type {string} */ name) => writtenTo(page, name);
  try {
    await openBook(page);

    await page.keyboard.press("Control+s");
    await statusShows(page, /Nichts gespeichert: kodex-buch\.xml, kodex-buch\.facs\.xml und kodex-buch\.app\.xml sind seit dem Öffnen unverändert\./);
    assert.deepEqual(await writes(), []);

    // An edit of the apparatus writes the apparatus alone.
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await selectWord(page, "#companion-editor", "erfundene");
    await page.keyboard.type("ausgedachte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.app\.xml\./);
    assert.deepEqual(await writes(), ["kodex-buch.app.xml"]);
    assert.equal(await written("kodex-buch.app.xml"), APP.replace("erfundene", "ausgedachte"), "the companion is written byte for byte as edited");
    assert.equal(await page.textContent("#save-state"), "");

    // An edit of the facsimile and of the document writes both, the document last.
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await selectWord(page, "#companion-editor", "00000011");
    await page.keyboard.type("00000012");
    await press(page, '#file-switch button[data-file=""]');
    await selectWord(page, "#editor", "zweite");
    await page.keyboard.type("letzte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml und kodex-buch\.xml\./);
    assert.deepEqual(await writes(), ["kodex-buch.app.xml", "kodex-buch.facs.xml", "kodex-buch.xml"]);
    assert.equal(await written("kodex-buch.xml"), BOOK.replace("zweite", "letzte"));
    assert.equal(await written("kodex-buch.facs.xml"), FACS.replace("00000011", "00000012"));

    // The document changed on disk: the question comes before any file is written, and keeping the file writes none.
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await selectWord(page, "#companion-editor", "00000010");
    await page.keyboard.type("00000013");
    await press(page, '#file-switch button[data-file=""]');
    await selectWord(page, "#editor", "beginnt");
    await page.keyboard.type("startet");
    await page.evaluate(() => /** @type {any} */ (window).__files.tamper("kodex-buch.xml", "<TEI/>"));
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match((await page.textContent("#ask-text")) ?? "", /kodex-buch\.xml wurde seit dem Speichern auf der Festplatte geändert/);
    assert.deepEqual(await page.locator("#ask-actions button").allTextContents(), ["Abbrechen", "Als neue Datei speichern", "Überschreiben"]);
    await page.click("#ask-actions button:text('Abbrechen')");
    await statusShows(page, /^Nicht gespeichert: kodex-buch\.xml blieb, wie es ist, daher wurde keine Datei geschrieben\./);
    assert.deepEqual(await writes(), ["kodex-buch.app.xml", "kodex-buch.facs.xml", "kodex-buch.xml"], "the facsimile was not written before the document was settled");
    assert.match((await page.textContent("#save-state")) ?? "", /Ungespeichert/);

    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    await page.click("#ask-actions button:text('Überschreiben')");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml und kodex-buch\.xml\./);
    assert.deepEqual((await writes()).slice(3), ["kodex-buch.facs.xml", "kodex-buch.xml"]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-08 without File System Access a book from the site hands the document and every companion to the browser as downloads", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/kodex-buch.xml", expected: [], picker: false, prepare: async (context) => (await imageService(context), await declined(context)) });
  const { page } = app;
  try {
    await page.waitForFunction(() => !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    /** @type {string[]} */
    const names = [];
    page.on("download", (d) => names.push(d.suggestedFilename()));
    await page.click("#tei-save");
    await statusShows(page, /kodex-buch\.facs\.xml, kodex-buch\.app\.xml und kodex-buch\.xml wurden dem Browser als Downloads übergeben/);
    for (let i = 0; i < 50 && names.length < 3; i++) await page.waitForTimeout(100);
    assert.deepEqual(names, ["kodex-buch.facs.xml", "kodex-buch.app.xml", "kodex-buch.xml"]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-08 a book from the site is saved with its companions into one folder, which asks before it replaces a file there and afterwards asks as for any file it wrote", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-buch.xml",
    expected: [],
    prepare: async (context) => (await imageService(context), await folder(context, { files: { "kodex-buch.xml": "<TEI/>" } })),
  });
  const { page } = app;
  const writes = () => writesOf(page);
  try {
    await page.waitForFunction(() => !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match((await page.textContent("#ask-text")) ?? "", /Der Ordner enthält bereits eine Datei kodex-buch\.xml/);
    await page.click("#ask-actions button:text('Überschreiben')");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml, kodex-buch\.app\.xml und kodex-buch\.xml\./);
    assert.deepEqual(await writes(), ["kodex-buch.facs.xml", "kodex-buch.app.xml", "kodex-buch.xml"]);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__files.text("kodex-buch.app.xml")), APP);

    // Written once, the file in the folder is the file of the document, and a change elsewhere is asked about as such.
    await selectWord(page, "#editor", "zweite");
    await page.keyboard.type("letzte");
    await page.evaluate(() => /** @type {any} */ (window).__files.tamper("kodex-buch.xml", "<TEI/>"));
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match((await page.textContent("#ask-text")) ?? "", /kodex-buch\.xml wurde seit dem Speichern auf der Festplatte geändert/);
    await page.click("#ask-actions button:text('Abbrechen')");
    assert.deepEqual(await writes(), ["kodex-buch.facs.xml", "kodex-buch.app.xml", "kodex-buch.xml"]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-15 an edition without the slot opens the book file as one document, whose includes stay text and whose pointers name nothing", { timeout: 60000 }, async () => {
  const server = await startServer(IMAGES);
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/buch.tei.xml",
    expected: [],
    prepare: async (context) => {
      await context.route(`${server.origin}/data/buch.tei.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: BOOK }));
    },
  });
  const { page } = app;
  try {
    await statusShows(page, /Keine eindeutige Faksimilefläche für den Seitenwechsel für #page_10/);
    assert.ok(await page.isHidden("#file-button"));
    assert.equal(await page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById("tei-file")).multiple), false);
    assert.equal(await app.text(), BOOK);
  } finally {
    await app.close();
    await server.close();
  }
});

/**
 * Opens the editor of the codex edition with the folder stub, opens the book
 * and runs `steps`; the files of the folder and the options of the stub come
 * from `options`.
 * @param {Parameters<typeof folder>[1] & { limit?: number }} options
 * @param {(page: import("playwright").Page) => Promise<void>} steps
 */
async function withBook(options, steps) {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { expected: [], limit: options.limit, prepare: async (context) => (await imageService(context), await folder(context, options)) });
  try {
    await openBook(app.page);
    await steps(app.page);
  } finally {
    await app.close();
    await server.close();
  }
}

/** Replaces a word in a view by typing over it. @param {import("playwright").Page} page @param {string} selector @param {string} word @param {string} by */
async function retype(page, selector, word, by) {
  await selectWord(page, selector, word);
  await page.keyboard.type(by);
}

test("TC-SAV-08 an edit of a companion alone asks for the editor and writes the record into the document after the companion", { timeout: 60000 }, async () => {
  await withBook({ code: "KX" }, async (page) => {
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await retype(page, "#companion-editor", "erfundene", "ausgedachte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.app\.xml und kodex-buch\.xml\./);
    assert.deepEqual(await writesOf(page), ["kodex-buch.app.xml", "kodex-buch.xml"]);
    assert.match((await writtenTo(page, "kodex-buch.xml")) ?? "", /<respStmt xml:id="editor-KX">/);
  });
});

test("TC-SAV-08 a refused permission for one file writes none", { timeout: 60000 }, async () => {
  await withBook({}, async (page) => {
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await retype(page, "#companion-editor", "erfundene", "ausgedachte");
    await press(page, '#file-switch button[data-file=""]');
    await retype(page, "#editor", "zweite", "letzte");
    await diskSwitch(page, "refused", ["kodex-buch.xml"]);
    await page.click("#tei-save");
    await statusShows(page, /^Nicht gespeichert: Der Browser hat das Schreiben in kodex-buch\.xml nicht erlaubt\./);
    assert.deepEqual(await writesOf(page), []);
    assert.match((await page.textContent("#save-state")) ?? "", /Ungespeichert/);
  });
});

test("TC-SAV-08 a save that stops after a companion names the files written, and the next opening finds the pointer the companion left", { timeout: 60000 }, async () => {
  await withBook({}, async (page) => {
    // The anchor of the apparatus entry is renamed in both files, as a new comment would write both.
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await retype(page, "#companion-editor", "stelle_1", "stelle_2");
    await press(page, '#file-switch button[data-file=""]');
    await retype(page, "#editor", "stelle_1", "stelle_2");
    await diskSwitch(page, "failing", ["kodex-buch.xml"]);
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.app\.xml, aber kodex-buch\.xml wurde nicht gespeichert: .*refused the write/);
    assert.deepEqual(await writesOf(page), ["kodex-buch.app.xml"]);
    assert.match((await page.textContent("#save-state")) ?? "", /Ungespeichert/);

    // Opened again, the files say what the save left: the apparatus points to an anchor the book on disk does not hold.
    await page.evaluate(() => document.getElementById("tei-open")?.click());
    await page.waitForSelector("#ask-dialog[open]");
    await page.click("#ask-actions button:text('Verwerfen und öffnen')");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await statusShows(page, /kodex-buch\.app\.xml, Zeile 4: #stelle_2 in @corresp nennt nichts im Dokument und seinen Begleitdateien\. Das hinterlässt auch ein Speichern, das nach dieser Datei und vor dem Dokument abbrach\./);
  });
});

test("TC-SAV-05 TC-SAV-08 a write of a companion that is not confirmed is named, and the next save asks about that file", { timeout: 60000 }, async () => {
  await withBook({ limit: 1500 }, async (page) => {
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await retype(page, "#companion-editor", "00000011", "00000012");
    await diskSwitch(page, "hanging", ["kodex-buch.facs.xml"]);
    await page.click("#tei-save");
    await statusShows(page, /^Speichern nicht bestätigt: kodex-buch\.facs\.xml: /);
    await diskSwitch(page, "hanging", []);
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match((await page.textContent("#ask-text")) ?? "", /Der letzte Speichervorgang in kodex-buch\.facs\.xml wurde nicht bestätigt/);
    await page.click("#ask-actions button:text('Überschreiben')");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml\./);
    assert.equal(await writtenTo(page, "kodex-buch.facs.xml"), FACS.replace("00000011", "00000012"));
  });
});

test("TC-SAV-04 TC-SAV-08 an acceptance covers the companions: an edit of one after it withdraws the acceptance, and a companion that is not well-formed stands against it", { timeout: 120000 }, async () => {
  await withBook({}, async (page) => {
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("valid-label")?.textContent === "TEI-konform", null, { timeout: 60000 });
    // A companion that is not well-formed takes the acceptance away.
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await selectWord(page, "#companion-editor", "listBibl");
    await page.keyboard.type("<");
    await statusShows(page, /kodex-buch\.app\.xml, Zeile \d+: nicht wohlgeformt/);
    await page.waitForFunction(() => /** @type {HTMLElement} */ (document.getElementById("accept")).hidden, null, { timeout: 15000 });
    await page.keyboard.press("Control+z");
    await page.click("#check-button");
    await page.waitForFunction(() => !(/** @type {HTMLElement} */ (document.getElementById("accept")).hidden), null, { timeout: 60000 });
    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("doc-state")?.dataset.state === "approved", null, { timeout: 60000 });

    // An edit of a companion after the acceptance is a change since, and saving writes the withdrawal into the document.
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await retype(page, "#companion-editor", "erfundene", "ausgedachte");
    await page.waitForFunction(() => document.getElementById("doc-state")?.dataset.state === "changed", null, { timeout: 15000 });
    await page.click("#tei-save");
    await statusShows(page, /Gespeichert in kodex-buch\.app\.xml und kodex-buch\.xml/);
    assert.match((await writtenTo(page, "kodex-buch.xml")) ?? "", /<revisionDesc status="draft">/);
  });
});

test("TC-SAV-08 a dropped book with its companions is saved with them into one folder", { timeout: 60000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: async (context) => (await imageService(context), await folder(context, { files: { "andere.xml": "<TEI/>" } })) });
  const { page } = app;
  try {
    await page.evaluate(
      ({ files }) => {
        const transfer = new DataTransfer();
        for (const [name, text] of Object.entries(files)) transfer.items.add(new File([text], name, { type: "application/xml" }));
        window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      },
      { files: { "kodex-buch.xml": BOOK, "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP } },
    );
    await page.waitForFunction(() => !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await retype(page, "#editor", "zweite", "letzte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml, kodex-buch\.app\.xml und kodex-buch\.xml\./);
    assert.deepEqual(await writesOf(page), ["kodex-buch.facs.xml", "kodex-buch.app.xml", "kodex-buch.xml"]);
    // Saved once, each file has its place, and the next save writes only what changed.
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await retype(page, "#companion-editor", "erfundene", "ausgedachte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.app\.xml\./);
    assert.deepEqual((await writesOf(page)).slice(3), ["kodex-buch.app.xml"]);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-15 a companion with CRLF line endings keeps them when lines are added in its view", { timeout: 60000 }, async () => {
  const crlf = FACS.replace(/\n/g, "\r\n");
  await withBook({ files: { "kodex-buch.xml": BOOK, "kodex-buch.facs.xml": crlf, "kodex-buch.app.xml": APP } }, async (page) => {
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await selectWord(page, "#companion-editor", "00000011");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("<!-- neu -->");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in kodex-buch\.facs\.xml\./);
    const written = (await writtenTo(page, "kodex-buch.facs.xml")) ?? "";
    assert.doesNotMatch(written, /[^\r]\n/, "every line break is CRLF");
    assert.equal(written.split("\r\n").length, crlf.split("\r\n").length + 1);
    assert.match(written, /<!-- neu -->\r\n/);
  });
});

test("TC-SAV-08 a book saved as a new file takes its companions along under derived names, rewrites its includes and changes nothing of the old files", { timeout: 60000 }, async () => {
  await withBook({}, async (page) => {
    await press(page, '#file-switch button[data-file="kodex-buch.facs.xml"]');
    await retype(page, "#companion-editor", "00000011", "00000012");
    await press(page, '#file-switch button[data-file=""]');
    await retype(page, "#editor", "zweite", "letzte");
    await page.evaluate(() => /** @type {any} */ (window).__files.tamper("kodex-buch.xml", "<TEI/>"));
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    await page.click("#ask-actions button:text('Als neue Datei speichern')");
    // The name is asked in the editor; one that an include cannot give keeps the dialog open.
    await page.waitForSelector("#asnew-dialog[open]");
    assert.equal(await page.inputValue("#asnew-name"), "kodex-buch.xml");
    await page.fill("#asnew-name", "neu #1.xml");
    await page.click("#asnew-choose");
    assert.match((await page.textContent("#asnew-error")) ?? "", /^neu #1\.xml kann eine Einbindung nicht nennen\./);
    assert.deepEqual(await writesOf(page), []);
    await page.fill("#asnew-name", "neu.xml");
    await page.press("#asnew-name", "Enter");
    await statusShows(page, /^Gespeichert in neu\.facs\.xml, neu\.app\.xml und neu\.xml\./);
    assert.deepEqual(await writesOf(page), ["neu.facs.xml", "neu.app.xml", "neu.xml"]);
    const book = (await writtenTo(page, "neu.xml")) ?? "";
    assert.equal(book, BOOK.replace("zweite", "letzte").replace('href="kodex-buch.facs.xml"', 'href="neu.facs.xml"').replace('href="kodex-buch.app.xml"', 'href="neu.app.xml"'));
    assert.equal(await writtenTo(page, "neu.app.xml"), APP);
    assert.equal(await writtenTo(page, "neu.facs.xml"), FACS.replace("00000011", "00000012"));
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__files.text("kodex-buch.xml")), "<TEI/>", "the old file stays as it was");
    assert.deepEqual(await switchNames(page), ["neu.xml", "neu.facs.xml", "neu.app.xml"]);
    assert.equal(await documentText(page), book);
    assert.equal(await page.textContent("#save-state"), "");

    // The new files are those of the document now: an edit of a companion goes into its new file.
    await press(page, '#file-switch button[data-file="neu.app.xml"]');
    await retype(page, "#companion-editor", "erfundene", "ausgedachte");
    await page.click("#tei-save");
    await statusShows(page, /^Gespeichert in neu\.app\.xml\./);
    assert.deepEqual((await writesOf(page)).slice(3), ["neu.app.xml"]);
    // Undo reaches an edit of the renamed companion.
    await page.focus("#companion-editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.equal(await companionShown(page), APP);
    // And an edit of a companion made before the new name: undo passes the edit of the document to reach it.
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await press(page, '#file-switch button[data-file="neu.facs.xml"]');
    assert.equal(await companionShown(page), FACS);
    // The includes keep naming the new files, since their rename lies outside the history.
    assert.match((await documentText(page)) ?? "", /href="neu\.facs\.xml"[\s\S]*href="neu\.app\.xml"/);
  });
});

test("TC-SAV-08 saved as new files, a name that meets a file of the opened document writes nothing, and a file of the folder is replaced only on request", { timeout: 60000 }, async () => {
  await withBook({ files: { "kodex-buch.xml": BOOK, "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP, "neu.app.xml": "<alt/>" } }, async (page) => {
    await retype(page, "#editor", "zweite", "letzte");
    await page.evaluate(() => /** @type {any} */ (window).__files.tamper("kodex-buch.xml", "<TEI/>"));
    const asNew = async (/** @type {string} */ to) => {
      await page.click("#tei-save");
      await page.waitForSelector("#ask-dialog[open]");
      await page.click("#ask-actions button:text('Als neue Datei speichern')");
      await page.waitForSelector("#asnew-dialog[open]");
      await page.fill("#asnew-name", to);
      await page.click("#asnew-choose");
    };
    // The same name in the same folder would meet the opened files.
    await asNew("kodex-buch.xml");
    await statusShows(page, /^Nicht gespeichert: kodex-buch\.facs\.xml ist eine Datei des geöffneten Dokuments/);
    assert.deepEqual(await writesOf(page), []);

    // A derived name that the folder holds is asked about, and kept, nothing is written.
    await asNew("neu.xml");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match((await page.textContent("#ask-text")) ?? "", /neu\.app\.xml/);
    assert.deepEqual(await page.locator("#ask-actions button").allTextContents(), ["Abbrechen", "Überschreiben"]);
    await page.click("#ask-actions button:text('Abbrechen')");
    await statusShows(page, /^Nicht gespeichert: neu\.app\.xml blieb, wie es ist/);
    assert.deepEqual(await writesOf(page), []);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__files.text("neu.app.xml")), "<alt/>");

    // Cancelled at its name, the save writes nothing either.
    await page.click("#tei-save");
    await page.waitForSelector("#ask-dialog[open]");
    await page.click("#ask-actions button:text('Als neue Datei speichern')");
    await page.waitForSelector("#asnew-dialog[open]");
    await page.click("#asnew-dialog button:text('Abbrechen')");
    await statusShows(page, /^Nicht gespeichert: kodex-buch\.xml blieb, wie es ist/);
    assert.deepEqual(await writesOf(page), []);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__files.text("kodex-buch.xml")), "<TEI/>");
  });
});

test("TC-EDT-18 a word at which a passage of a companion ends is deleted with a note that names the companion, and undo brings the word back", { timeout: 60000 }, async () => {
  const book = BOOK.replace("mitten im Kodex.", '<w xml:id="w_1">mitten</w> <w xml:id="w_2">im</w> <w xml:id="w_3">Kodex</w>.');
  const facs = FACS.replace('<zone xml:id="line_10_2"', '<zone xml:id="bild_1" start="#w_1" end="#w_2" points="10,50 90,50 90,60 10,60"/>\n    <zone xml:id="line_10_2"');
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await folder(context, { files: { "kodex-buch.xml": book, "kodex-buch.facs.xml": facs, "kodex-buch.app.xml": APP } });
      await context.route("**/edition/edition.js", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace("export default {", 'export default {\n  words: { element: "w" },') });
      });
    },
  });
  const { page } = app;
  try {
    await openBook(page);
    await page.click("#view-text");
    await page.getByText("mitten im Kodex").waitFor();
    await selectWord(page, "#editor", ">im<");
    await page.keyboard.press("Delete");
    await statusShows(page, /„im“.*kodex-buch\.facs\.xml/);
    assert.equal((await documentText(page)).includes("w_2"), false);
    await page.keyboard.press("Control+z");
    assert.equal(await documentText(page), book);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-04 a pointer that already lacked its target in the opened files is named and accepted only by a second step, and one that is new stands against the acceptance", { timeout: 120000 }, async () => {
  const files = { "kodex-buch.xml": BOOK.replace('facs="#page_11"', 'facs="#page_99"'), "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP.replace('corresp="#stelle_1"', 'corresp="#stelle_9"') };
  await withBook({ files }, async (page) => {
    const state = () => page.evaluate(() => [document.getElementById("doc-state")?.dataset.state, document.getElementById("doc-state-detail")?.textContent, document.getElementById("work-button")?.innerText]);
    const accept = () => page.locator("#accept");
    await page.click("#check-button");
    await accept().waitFor({ state: "visible", timeout: 60000 });
    assert.deepEqual((await state()).slice(0, 2), ["ready", "mit 2 bekannten Fehlern"]);

    // The question names both, and leaving it accepts nothing.
    await accept().click();
    const said = await page.locator("#ask-dialog").innerText();
    assert.ok(said.includes("#page_99") && said.includes("#stelle_9") && said.includes("kodex-buch.app.xml"), said);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Abbrechen", "the safe answer has the focus");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("ask-dialog")).open));
    assert.equal((await state())[0], "ready");
    assert.equal(await documentText(page), files["kodex-buch.xml"]);

    // A pointer broken since the opening is counted beside no open place and withholds the acceptance.
    await selectWord(page, "#editor", "line_11_1");
    await page.keyboard.type("line_77");
    await page.waitForFunction(() => document.getElementById("doc-state-detail")?.textContent === "1 ungelöster Fehler", null, { timeout: 15000 });
    assert.equal(await accept().isHidden(), true);
    for (let i = 0; i < 7 && (await documentText(page)) !== files["kodex-buch.xml"]; i++) await page.keyboard.press("Control+z");
    assert.equal(await documentText(page), files["kodex-buch.xml"]);

    await page.click("#check-button");
    await accept().waitFor({ state: "visible", timeout: 60000 });
    await accept().click();
    await page.click('#ask-dialog button[value="accept"]');
    await page.waitForFunction(() => document.getElementById("doc-state")?.dataset.state === "approved", null, { timeout: 60000 });
    assert.match(String(await documentText(page)), /status="approved"[^>]*>[^<]*2 bekannte Fehler/, "the record says that faults were taken along");
  });
});

/** Replaces a passage of a view as one edit. @param {import("playwright").Page} page @param {string} selector @param {string} from @param {string} to */
const swap = (page, selector, from, to) =>
  page.evaluate(
    async ([selector, from, to]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(`${selector} .cm-editor`))));
      const at = view.state.doc.toString().indexOf(from);
      if (at < 0) throw new Error(`${from} is not in the text`);
      view.dispatch({ changes: { from: at, to: at + from.length, insert: to }, userEvent: "input" });
    },
    [selector, from, to],
  );
/** Waits for the state of the document and its detail. @param {import("playwright").Page} page @param {string} state @param {string} detail */
async function stateIs(page, state, detail) {
  const read = () => page.evaluate(() => [document.getElementById("doc-state")?.dataset.state, document.getElementById("doc-state-detail")?.textContent]);
  await page.waitForFunction(([s, d]) => document.getElementById("doc-state")?.dataset.state === s && document.getElementById("doc-state-detail")?.textContent === d, [state, detail], { timeout: 30000 }).catch(async () => assert.deepEqual([...(await read()), await page.textContent("#xml-status")], [state, detail]));
}
// Both includes stand before the damage, so both companions open with the book.
const APPARATUS = '<xi:include href="kodex-buch.app.xml"/>';
const damaged = { "kodex-buch.xml": BOOK.replace(APPARATUS, "").replace("<text>", `${APPARATUS}<text>`).replace('facs="#page_11"', 'facs="#page_99"').replace("<body>", "<body><p <"), "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP };

test("TC-SAV-04 the faults of a file that opened damaged are known from its first readable state on, and a later one is new", { timeout: 120000 }, async () => {
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: async (context) => (await imageService(context), await folder(context, { files: damaged })) });
  const { page } = app;
  try {
    await page.click("#start-open");
    await statusShows(page, /Die Datei kodex-buch\.xml ist beschädigt/);
    assert.doesNotMatch((await page.textContent("#xml-status")) ?? "", /stelle_1/, "a damaged file is not read for what it lacks");
    await swap(page, "#editor", "<body><p <", "<body>");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await statusShows(page, /#page_99\. Ob das schon beim Öffnen vorhanden war, ist nicht bekannt\./);
    await page.click("#check-button");
    await stateIs(page, "ready", "mit einem bekannten Fehler");
    // The anchor stood behind the damage, so its loss is new whatever the damaged text seemed to lack.
    await swap(page, "#editor", '<anchor xml:id="stelle_1"/>', "");
    await stateIs(page, "draft", "1 ungelöster Fehler");
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-04 the faults of a document whose companion opened damaged are known once the companion can be read", { timeout: 120000 }, async () => {
  const files = { "kodex-buch.xml": BOOK.replace('facs="#page_11"', 'facs="#page_99"'), "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP.replace("#stelle_1", "#stelle_9").replace("<listBibl>", "<listBibl><p <") };
  await withBook({ files }, async (page) => {
    await statusShows(page, /kodex-buch\.app\.xml.*nicht wohlgeformt/i);
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await swap(page, "#companion-editor", "<listBibl><p <", "<listBibl>");
    await press(page, '#file-switch button[data-file=""]');
    await statusShows(page, /#stelle_9.*Ob das schon beim Öffnen vorhanden war/);
    await page.click("#check-button");
    await stateIs(page, "ready", "mit 2 bekannten Fehlern");
  });
});

test("TC-SAV-04 the faults of the opened files are known also where the person typed before the first check answered", { timeout: 120000 }, async () => {
  const files = { "kodex-buch.xml": BOOK.replace('facs="#page_11"', 'facs="#page_99"'), "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP.replace("#stelle_1", "#stelle_9") };
  const server = await startServer(CODEX);
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await folder(context, { files });
      const js = (/** @type {string} */ body) => (/** @type {any} */ route) => route.fulfill({ status: 200, contentType: "text/javascript", body });
      await context.route(`${server.origin}/core/js/check-worker.js`, js(`import "./slow.js";\nimport "./check-worker.js?own";\n`));
      // Every answer of the check waits, so both files are edited before the first one.
      await context.route(`${server.origin}/core/js/slow.js`, js(`self.addEventListener("message", () => { for (const until = Date.now() + 700; Date.now() < until; ); });\n`));
    },
  });
  const { page } = app;
  try {
    await page.click("#start-open");
    // The companions are named after the text of the book has loaded.
    await page.waitForSelector('#file-switch button[data-file="kodex-buch.app.xml"]', { state: "attached", timeout: 15000 });
    await swap(page, "#editor", "Hier beginnt", "Da beginnt");
    await press(page, '#file-switch button[data-file="kodex-buch.app.xml"]');
    await swap(page, "#companion-editor", "erfundene", "ausgedachte");
    assert.notEqual(await page.textContent("#wf-label"), "Wohlgeformt", "no check has answered yet");
    await press(page, '#file-switch button[data-file=""]');
    await statusShows(page, /#stelle_9.*Beim Öffnen vorhanden/);
    await page.click("#check-button");
    await stateIs(page, "ready", "mit 2 bekannten Fehlern");
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-SAV-04 TC-SAV-08 the known faults stay known once the book and its companions are saved under new names", { timeout: 120000 }, async () => {
  const files = { "kodex-buch.xml": BOOK, "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP.replace("#stelle_1", "#stelle_9") };
  await withBook({ files }, async (page) => {
    await page.click("#check-button");
    await stateIs(page, "ready", "mit einem bekannten Fehler");
    await retype(page, "#editor", "zweite", "letzte");
    await page.evaluate(() => /** @type {any} */ (window).__files.tamper("kodex-buch.xml", "<TEI/>"));
    await page.click("#tei-save");
    await page.click("#ask-actions button:text('Als neue Datei speichern')");
    await page.fill("#asnew-name", "neu.xml");
    await page.press("#asnew-name", "Enter");
    await statusShows(page, /^Gespeichert in neu\.facs\.xml, neu\.app\.xml und neu\.xml\./);
    await page.click("#check-button");
    await stateIs(page, "ready", "mit einem bekannten Fehler");
    assert.match((await page.textContent("#xml-status")) ?? "", /neu\.app\.xml.*Beim Öffnen vorhanden/);
  });
});

test("TC-SAV-04 the faults of a book opened without one of its companions stay known when the include of the missing one goes", { timeout: 120000 }, async () => {
  const server = await startServer(CODEX);
  const files = { "kodex-buch.xml": BOOK, "kodex-buch.app.xml": APP.replace("#stelle_1", "#stelle_9") };
  const app = await openEditor(browser, server.origin, { expected: [], prepare: async (context) => (await imageService(context), await folder(context, { files })) });
  const { page } = app;
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await swap(page, "#editor", '<xi:include href="kodex-buch.facs.xml"/>', "");
    await statusShows(page, /#stelle_9.*Beim Öffnen vorhanden/);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-EDT-18 the note on a split keeps what it says when letters typed on touch a passage of a companion", { timeout: 120000 }, async () => {
  const server = await startServer(CODEX);
  const files = { "kodex-buch.xml": BOOK.replace("Buches.", "").replace('<anchor xml:id="stelle_1"/>', '<w norm="Straße" orig="ſtraze">ſtraze</w><anchor xml:id="stelle_1"/>'), "kodex-buch.facs.xml": FACS, "kodex-buch.app.xml": APP };
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await imageService(context);
      await folder(context, { files });
      const source = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
      const words = 'export default { ...base, words: { element: "w", readings: ["orig"], splitReset: ["norm"], firstChild: ["choice"] }, apparatus: base.apparatus };\n';
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: source.replace("export default {", "const base = {") + words }));
    },
  });
  const { page } = app;
  try {
    await page.click("#start-open");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await page.click("#view-text");
    await caretAt(page, ">ſtraze<", 2);
    await page.keyboard.press(" ");
    await statusShows(page, /norm „Straße“/);
    await page.keyboard.type("s");
    await statusShows(page, /norm „Straße“.*kodex-buch\.app\.xml/);
    assert.match((await page.textContent("#xml-status")) ?? "", /norm „Straße“/);
  } finally {
    await app.close();
    await server.close();
  }
});
