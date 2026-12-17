// TC-REG-03 and TC-REG-04 on the trial edition test/editions/register: the
// right column switches between facsimile and register and remembers it, the
// register lists its entries with search, kind filter, identifier and the
// references of the open document, in rs/@ref and ref/@target, and before
// them the identifiers that name no entry; a row leads to its references.
// Linking a passage searches over every kind, sets the kind of the chosen
// entry, and adds a missing entry to the register file of the computer,
// which the next save writes with the document, after the comparison with
// the disk and reading back. The example edition, whose registers have no panel,
// keeps the facsimile alone.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, startServer } from "./harness.mjs";
import { selectText } from "./scenario.mjs";

const REGISTER_EDITION = join(import.meta.dirname, "..", "editions", "register");
const LETTER = await readFile(join(REGISTER_EDITION, "data", "brief.xml"), "utf8");
const REGISTER = await readFile(join(REGISTER_EDITION, "data", "register.json"), "utf8");

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * The letter and the register file on the disk of the computer behind the
 * pickers: the open dialog returns the register file where it is asked for
 * JSON and the letter otherwise. Each write is recorded with its file name,
 * and `tamper` writes a file as another program would.
 * @param {import("playwright").BrowserContext} context
 */
async function disk(context) {
  await context.addInitScript(
    ({ letter, register }) => {
      const w = /** @type {any} */ (window);
      sessionStorage.setItem("teicrafter-register:pseudonym-declined", "1");
      /** @type {Record<string, { bytes: Uint8Array, mtime: number }>} */
      const files = { "brief.xml": { bytes: new TextEncoder().encode(letter), mtime: 1761800000000 }, "register.json": { bytes: new TextEncoder().encode(register), mtime: 1761800000000 } };
      /** @type {{ name: string, text: string }[]} */
      const writes = [];
      /** @type {Map<string, any>} */
      const handles = new Map();
      const handleOf = (/** @type {string} */ name) => {
        if (!handles.has(name))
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
        return handles.get(name);
      };
      w.__disk = {
        writes,
        text: (/** @type {string} */ name) => new TextDecoder().decode(files[name].bytes),
        tamper: (/** @type {string} */ name, /** @type {string} */ text) => (files[name] = { bytes: new TextEncoder().encode(text), mtime: files[name].mtime + 5000 }),
      };
      w.showOpenFilePicker = async (/** @type {any} */ options) => [handleOf(JSON.stringify(options?.types ?? []).includes(".json") ? "register.json" : "brief.xml")];
    },
    { letter: LETTER, register: REGISTER },
  );
}

/** The rows of the register panel as their text, in order. @param {import("playwright").Page} page */
const rows = (page) => page.locator("#register-list > li").evaluateAll((items) => items.map((li) => /** @type {HTMLElement} */ (li).innerText.replace(/\s+/g, " ").trim()));

/** The text of the document as the editor holds it. @param {import("playwright").Page} page */
const documentText = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    return /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))))?.state.sliceDoc();
  });

/** Opens the letter from the disk of the computer and waits for its check. @param {import("playwright").Page} page */
async function openLetter(page) {
  await page.click("#start-open");
  await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("brief.xml"), null, { timeout: 15000 });
  await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
}

test("TC-REG-03 the right column shows the register with the references of the document and the identifiers without an entry, filtered and searched, leads to a reference and is remembered", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/brief.xml", expected: [] });
  const { page } = app;
  try {
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.ok(await page.isVisible("#column-switch"));
    assert.ok(await page.isHidden("#register-panel"), "the facsimile is shown first");
    await page.click("#column-register");
    assert.ok(await page.isHidden("#viewer"));
    await page.waitForFunction(() => document.querySelectorAll("#register-list .register-entry").length > 0);
    // The reference to an identifier the register lacks stands first; the nested place and the handbook form ref/@target count.
    assert.deepEqual(await rows(page), [
      "1 Kennung ohne Eintrag",
      "Hans_Beispiel Person, nicht im Register 1 Verweis",
      "3 Einträge",
      "Anna Muster Person, Anna_Muster 2 Verweise",
      "Hans von Musterstadt Person, Musterstadt 1 Verweis",
      "Musterstadt an der Probe Ort, Musterstadt 2 Verweise",
    ]);
    assert.match(await page.textContent("#register-status") ?? "", /Gelesen aus data\/register\.json der Website/);
    await page.selectOption("#register-kind", "place");
    assert.deepEqual(await rows(page), ["Musterstadt an der Probe Ort, Musterstadt 2 Verweise"]);
    await page.selectOption("#register-kind", "");
    await page.fill("#register-search", "anna");
    await page.waitForFunction(() => document.querySelectorAll("#register-list > li").length === 1);
    assert.deepEqual(await rows(page), ["Anna Muster Person, Anna_Muster 2 Verweise"]);
    // A row leads to its references one after the other, the handbook form included.
    await page.click(".register-entry");
    const selected = () => page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const { from, to } = view.state.selection.main;
      return [view.state.sliceDoc(from - 40, from).replace(/^.*</s, "<"), view.state.sliceDoc(from, to)];
    });
    assert.deepEqual(await selected(), ['<rs type="person" ref="Anna_Muster">', "Anna"]);
    await page.click(".register-entry");
    assert.deepEqual(await selected(), ['<ref type="person" target="Anna_Muster">', "Anna"]);
    // Unlinking the nested place removes its two tags in one step, one undo gives the bytes back, and the counts follow.
    await page.fill("#register-search", "");
    await page.click("#view-text");
    await page.mouse.move(0, 0);
    // The card of the person who shares the identifier of the place names the person, the entry of its kind.
    await page.locator(".cm-content .tv-mark:has(.tv-mark)").first().hover();
    await page.waitForFunction(() => /Hans von Musterstadt/.test(document.getElementById("mark-card")?.textContent ?? ""));
    assert.doesNotMatch(await page.textContent("#mark-card"), /an der Probe/);
    await page.mouse.move(0, 0);
    await page.waitForSelector("#mark-card", { state: "hidden" });
    await page.locator(".cm-content .tv-mark .tv-mark").first().hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    await page.click("#mark-card-remove");
    const unlinked = LETTER.replace('Hans von <rs type="place" ref="Musterstadt">Musterstadt</rs></rs>', "Hans von Musterstadt</rs>");
    assert.equal(await documentText(page), unlinked);
    await page.waitForFunction(() => /Musterstadt an der Probe Ort, Musterstadt 1 Verweis/.test(document.getElementById("register-list")?.innerText.replace(/\s+/g, " ") ?? ""));
    await page.keyboard.press("Control+z");
    assert.equal(await documentText(page), LETTER);
    await page.click("#view-xml");
    // The count follows an edit of the document.
    await selectText(page, '<ref type="person" target="Anna_Muster">Anna</ref>');
    await page.keyboard.type("Anna");
    await page.waitForFunction(() => /Anna Muster Person, Anna_Muster 1 Verweis/.test(document.getElementById("register-list")?.innerText.replace(/\s+/g, " ") ?? ""));
    // The choice of the column is remembered.
    await page.reload();
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    assert.ok(await page.isVisible("#register-panel"));
    assert.equal(await page.getAttribute("#column-register", "aria-pressed"), "true");
    await page.click("#column-facs");
    assert.ok(await page.isVisible("#viewer"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-04 linking a passage searches every kind, sets the kind of the entry chosen, adds a missing entry to the register file of the computer and saves it with the document after comparing it with the disk", { timeout: 90000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: disk });
  const { page } = app;
  try {
    await openLetter(page);
    // One search goes over persons and places, and the place chosen sets the kind.
    await selectText(page, "Musterstadt</rs>", 0, "Musterstadt".length);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.waitForSelector("#mark-ref-registers .result");
    const hits = await page.locator("#mark-ref-registers .result").allInnerTexts();
    assert.deepEqual(hits.map((h) => h.replace(/\s+/g, " ")), ["Musterstadt an der Probe Ort, Musterstadt", "Hans von Musterstadt Person, Musterstadt"]);
    await page.locator("#mark-ref-registers .result", { hasText: "Ort" }).click();
    assert.equal(await page.inputValue("#mark-type"), "place");
    await page.keyboard.press("Escape");

    // A name the register lacks becomes a new entry of the register file of the computer.
    await selectText(page, "Bertha Probe");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.waitForFunction(() => /Keine Treffer/.test(document.getElementById("mark-ref-status")?.textContent ?? ""));
    // Escape closes the form of a new entry and leaves the dialog open.
    await page.click("#mark-ref-new");
    await page.press("#mark-ref-new-label", "Escape");
    assert.equal(await page.isVisible("#mark-ref-new-form"), false);
    assert.equal(await page.isVisible("#mark-dialog"), true);
    await page.click("#mark-ref-new");
    assert.equal(await page.inputValue("#mark-ref-new-label"), "Bertha Probe");
    await page.selectOption("#mark-ref-new-type", "person");
    await page.fill("#mark-ref-new-target", "Bertha Probe");
    await page.click("#mark-ref-new-add");
    // The register file opens with the first entry, and an identifier with a space is refused before it is added.
    await page.waitForFunction(() => /Kennung/.test(document.getElementById("mark-ref-new-message")?.textContent ?? ""));
    await page.fill("#mark-ref-new-target", "Bertha_Probe");
    await page.press("#mark-ref-new-target", "Enter");
    await page.waitForFunction(() => /aufgenommen/.test(document.getElementById("mark-ref-status")?.textContent ?? ""));
    assert.equal(await page.inputValue("#mark-ref"), "Bertha_Probe");
    assert.equal(await page.inputValue("#mark-type"), "person");
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    const linked = LETTER.replace("Bertha Probe kam", '<rs type="person" ref="Bertha_Probe">Bertha Probe</rs> kam');
    assert.equal(await documentText(page), linked);
    assert.equal(await page.getAttribute("#tei-save", "data-unsaved"), "");

    // The register file is compared with the disk before it is written: changed elsewhere, the person is asked.
    await page.evaluate((text) => /** @type {any} */ (window).__disk.tamper("register.json", text), REGISTER.replace("Anna Muster", "Anna Muster-Probe"));
    await page.keyboard.press("Control+s");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match(await page.textContent("#ask-dialog") ?? "", /register\.json/);
    await page.click('#ask-dialog button[value=""]');
    await page.waitForFunction(() => /nicht gespeichert/i.test(document.getElementById("xml-status")?.textContent ?? ""));
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__disk.writes), []);

    // Saved again with the disk as it was: the register file first, then the document, each by the entry or the link alone.
    await page.evaluate((text) => /** @type {any} */ (window).__disk.tamper("register.json", text), REGISTER);
    await page.keyboard.press("Control+s");
    await page.waitForSelector("#ask-dialog[open]");
    await page.click('#ask-dialog button[value="overwrite"]');
    await page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    const writes = await page.evaluate(() => /** @type {any} */ (window).__disk.writes);
    assert.deepEqual(writes.map((/** @type {{ name: string }} */ w) => w.name), ["register.json", "brief.xml"]);
    const at = REGISTER.lastIndexOf("}", REGISTER.lastIndexOf("]")) + 1;
    const entry = `,\n    {\n      "type": "person",\n      "target": "Bertha_Probe",\n      "label": "Bertha Probe",\n      "gnd": ""\n    }`;
    assert.equal(writes[0].text, REGISTER.slice(0, at) + entry + REGISTER.slice(at));
    assert.equal(writes[1].text, linked);
    assert.equal(await page.getAttribute("#tei-save", "data-unsaved"), null);

    // The register shows the new entry from the file of the computer with its reference.
    await page.click("#column-register");
    await page.waitForFunction(() => /Bertha Probe Person, Bertha_Probe 1 Verweis/.test(document.getElementById("register-list")?.innerText.replace(/\s+/g, " ") ?? ""));
    assert.match(await page.textContent("#register-status") ?? "", /Gelesen aus register\.json des Computers\./);
    await page.click("#column-facs");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-04 a folder opened for its documents supplies the register file at its top, which the save writes back into the folder", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const inFolder = REGISTER.replace('"label": "Anna Muster"', '"label": "Anna Muster im Ordner"');
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: (context) =>
      context.addInitScript(
        ({ letter, register }) => {
          const w = /** @type {any} */ (window);
          sessionStorage.setItem("teicrafter-register:pseudonym-declined", "1");
          /** @type {Record<string, string>} */
          const files = { "brief.xml": letter, "register.json": register };
          /** @type {string[]} */
          const writes = (w.__folderWrites = []);
          /** @type {Record<string, number>} */
          const mtimes = { "brief.xml": 1761800000000, "register.json": 1761800000000 };
          // No open dialog may be asked for: the folder supplies the register file.
          w.showOpenFilePicker = async () => {
            throw new Error("the open dialog was asked for");
          };
          const handleOf = (/** @type {string} */ name) => ({
            kind: "file",
            name,
            queryPermission: async () => "granted",
            requestPermission: async () => "granted",
            getFile: async () => new File([files[name]], name, { lastModified: mtimes[name] }),
            createWritable: async () => {
              let pending = "";
              return {
                write: async (/** @type {any} */ data) => {
                  pending = typeof data === "string" ? data : new TextDecoder().decode(data);
                },
                close: async () => {
                  files[name] = pending;
                  mtimes[name] += 1000;
                  writes.push(name);
                },
                abort: async () => {},
              };
            },
          });
          w.showDirectoryPicker = async () => ({
            kind: "directory",
            name: "klon",
            queryPermission: async () => "granted",
            requestPermission: async () => "granted",
            async *values() {
              for (const name of Object.keys(files)) yield handleOf(name);
            },
            getDirectoryHandle: async () => {
              throw new DOMException("missing", "NotFoundError");
            },
            getFileHandle: async (/** @type {string} */ name) => {
              if (!(name in files)) throw new DOMException("missing", "NotFoundError");
              return handleOf(name);
            },
          });
          w.__folderText = (/** @type {string} */ name) => files[name];
        },
        { letter: LETTER, register: inFolder },
      ),
  });
  const { page } = app;
  try {
    await page.click("#start-docs");
    await page.click("#docs-folder");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 1);
    await page.click("#docs-list .doc-item");
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await page.click("#column-register");
    await page.waitForFunction(() => /Anna Muster im Ordner/.test(document.getElementById("register-list")?.innerText ?? ""));
    assert.match(await page.textContent("#register-status") ?? "", /Gelesen aus register\.json des Computers\./);

    await selectText(page, "Bertha Probe");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.waitForFunction(() => /Keine Treffer/.test(document.getElementById("mark-ref-status")?.textContent ?? ""));
    await page.click("#mark-ref-new");
    await page.selectOption("#mark-ref-new-type", "person");
    await page.fill("#mark-ref-new-target", "Bertha_Probe");
    await page.click("#mark-ref-new-add");
    await page.waitForFunction(() => /aufgenommen/.test(document.getElementById("mark-ref-status")?.textContent ?? ""));
    await page.click("#mark-apply");
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__folderWrites), ["register.json", "brief.xml"]);
    const written = await page.evaluate(() => /** @type {any} */ (window).__folderText("register.json"));
    assert.ok(written.startsWith(inFolder.slice(0, inFolder.lastIndexOf("}", inFolder.lastIndexOf("]")) + 1)), "the entry is added to the file of the folder");
    assert.match(written, /"target": "Bertha_Probe"/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-03 an edition whose registers have no panel keeps the facsimile alone in the right column", { timeout: 30000 }, async () => {
  const server = await startServer();
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    assert.ok(await app.page.isHidden("#column-switch"));
    assert.ok(await app.page.isHidden("#register-panel"));
  } finally {
    await app.close();
    await server.close();
  }
});
