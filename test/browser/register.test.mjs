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
import { selection, selectText } from "./scenario.mjs";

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
 * @param {import("playwright").BrowserContext} context @param {string} [text] the letter
 */
async function disk(context, text = LETTER) {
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
    { letter: text, register: REGISTER },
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

test("TC-REG-03 a phone register hit reveals the referenced text", async () => {
  const server = await startServer(REGISTER_EDITION);
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/brief.xml", expected: [],
    device: { viewport: { width: 320, height: 658 }, isMobile: true, hasTouch: true },
  });
  const { page } = app;
  try {
    await page.waitForSelector('#workspace[data-view="text"]');
    await page.tap("#show-facs");
    const fits = await page.locator("#column-switch button:not([hidden])").evaluateAll(buttons =>
      buttons.length === 2 && buttons.every(b => b.clientWidth > 0 && b.scrollWidth <= b.clientWidth));
    await page.tap("#column-register");
    await page.fill("#register-search", "anna");
    await page.waitForFunction(() => document.querySelectorAll("#register-list > li").length === 1);
    await page.tap(".register-entry");
    assert.equal(await page.getAttribute("#workspace", "data-show"), "text");
    assert.ok(await page.isVisible("#editor"));
    assert.ok(fits, "both labels fit their buttons");
    const first = await selection(page);
    assert.equal(LETTER.slice(first.from, first.to), "Anna");
    await page.tap("#show-facs");
    await page.tap(".register-entry");
    const second = await selection(page);
    assert.equal(LETTER.slice(second.from, second.to), "Anna");
    assert.ok(second.from > first.from);
    assert.ok(await page.isVisible("#editor"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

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
    // The entry this text was linked to before stands first and only there.
    await page.waitForSelector("#mark-ref-registers .result");
    const hits = await page.locator("#mark-ref-linked .result, #mark-ref-registers .result").allInnerTexts();
    assert.deepEqual(hits.map((h) => h.replace(/\s+/g, " ")), ["Musterstadt an der Probe Alt+Enter Ort, Musterstadt, 1-mal hier", "Hans von Musterstadt Person, Musterstadt"]);
    await page.locator("#mark-ref-linked .result", { hasText: "Ort" }).click();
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

/**
 * A folder of the computer behind the folder picker, by file name. The writes
 * are recorded, and the open dialog fails, since the folder supplies every file.
 * @param {import("playwright").BrowserContext} context @param {Record<string, string>} contents
 */
const folderDisk = (context, contents) =>
  context.addInitScript(
    (files) => {
      const w = /** @type {any} */ (window);
      sessionStorage.setItem("teicrafter-register:pseudonym-declined", "1");
      /** @type {string[]} */
      const writes = (w.__folderWrites = []);
      /** @type {Record<string, number>} */
      const mtimes = Object.fromEntries(Object.keys(files).map((name) => [name, 1761800000000]));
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
    contents,
  );

test("TC-REG-04 a folder opened for its documents supplies the register file at its top, which the save writes back into the folder", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const inFolder = REGISTER.replace('"label": "Anna Muster"', '"label": "Anna Muster im Ordner"');
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: (context) => folderDisk(context, { "brief.xml": LETTER, "register.json": inFolder }),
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

const TEMPLATE = await readFile(join(import.meta.dirname, "..", "..", "template", "edition", "authorities.js"), "utf8");
const recorded = async (/** @type {string} */ name) => JSON.parse(await readFile(join(import.meta.dirname, "..", "unit", "authority-answers", name), "utf8"));
const GND = await recorded("gnd.json");
const WIKIDATA = await recorded("wikidata.json");

/**
 * The register edition with the search in both authorities of the template,
 * which answer from the recordings, or fail where `down` names the host.
 * @param {import("playwright").BrowserContext} context @param {string} origin @param {{ asked: string[], down: string }} services
 */
async function authorities(context, origin, services) {
  const source = (await readFile(join(REGISTER_EDITION, "edition", "edition.js"), "utf8"))
    .replace("export default {", 'import { gnd, wikidata, wikidataPattern } from "./authorities.js";\nexport default {\n  authorities: { gnd, wikidata },')
    .replace('required: false },\n      ],', 'required: false },\n        { field: "wikidata", label: "Wikidata", pattern: wikidataPattern, required: false },\n      ],\n      authorities: [\n        { authority: "gnd", field: "gnd", types: { person: "Person", place: "PlaceOrGeographicName" } },\n        { authority: "wikidata", field: "wikidata", types: { person: "person" } },\n      ],');
  assert.match(source, /types: \{ person: "person" \}/);
  const js = (/** @type {string} */ body) => ({ status: 200, contentType: "text/javascript", body });
  await context.route(`${origin}/edition/edition.js`, (route) => route.fulfill(js(source)));
  await context.route(`${origin}/edition/authorities.js`, (route) => route.fulfill(js(TEMPLATE)));
  await context.route(/^https:\/\/(lobid\.org|www\.wikidata\.org)\//, (route) => {
    const url = new URL(route.request().url());
    services.asked.push(`${url.host} ${url.searchParams.get("q") ?? url.searchParams.get("search") ?? ""}`.trim());
    if (services.down === url.host) return route.abort();
    const json = url.host === "lobid.org" ? (url.searchParams.get("filter") === "type:Person" ? GND.goethe : GND.wien) : url.searchParams.get("action") === "wbsearchentities" ? WIKIDATA.search : WIKIDATA.entities;
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(json) });
  });
}

test("TC-REG-05 an identifier is searched in the authorities only after a click, chosen by keyboard or pointer and kept in the entry, in the form of a new entry and in the register panel", { timeout: 90000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const services = { asked: /** @type {string[]} */ ([]), down: "" };
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await disk(context);
      await authorities(context, server.origin, services);
    },
  });
  const { page } = app;
  const shot = async (/** @type {string} */ name) => {
    if (process.env.SHOTS) for (const [width, height] of [[1280, 800], [360, 740]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: join(process.env.SHOTS, `${name}-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  /** Whether nothing of a part reaches beyond its width, as a long line of a hit would. @param {string} selector */
  const fits = (selector) => page.locator(selector).evaluate((e) => e.scrollWidth <= e.clientWidth);
  try {
    await openLetter(page);
    await selectText(page, "Bertha Probe");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.click("#mark-ref-new");
    await page.selectOption("#mark-ref-new-type", "person");
    await page.fill("#mark-ref-new-target", "Bertha_Probe");
    const form = page.locator("#mark-ref-new-form");
    await form.locator(".authority-open").click();
    assert.equal(await form.locator(".authority-open").innerText(), "Kennung in GND und Wikidata suchen");
    assert.equal(await form.locator(".authority-query").inputValue(), "Bertha Probe");
    assert.match(await form.locator(".authority-search .field-hint").innerText(), /nur der Name aus diesem Feld an lobid\.org und www\.wikidata\.org/);
    assert.deepEqual(services.asked, [], "opening the search asks nothing");
    await form.locator(".authority-query").fill("Johann Goethe");
    assert.deepEqual(services.asked, [], "typing asks nothing");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("#mark-ref-new-form .result").length > 10);
    assert.deepEqual([...services.asked].sort(), ["lobid.org Johann Goethe", "www.wikidata.org", "www.wikidata.org Johann Goethe"]);
    assert.equal(await page.isVisible("#mark-dialog"), true);
    assert.ok(await fits("#mark-dialog"), "a long description widens nothing");
    await shot("authority-new");
    // The arrow keys lead through the hits one by one, and Enter takes one.
    const hit = form.locator(".result", { hasText: "118540238" });
    assert.match(await hit.innerText(), /Goethe, Johann Wolfgang von\s+1749 bis 1832/);
    const steps = await form.locator(".result").evaluateAll((all) => all.findIndex((b) => /** @type {HTMLElement} */ (b).dataset.id === "118540238"));
    for (let i = 0; i <= steps; i++) await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.id), "118540238");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#mark-ref-new-gnd"), "118540238");
    await form.locator(".result", { hasText: "Q5879" }).click();
    assert.equal(await page.inputValue("#mark-ref-new-wikidata"), "Q5879");
    assert.equal(await page.inputValue("#mark-ref-new-label"), "Bertha Probe", "the name of the entry stays");
    // Escape closes the search and leaves the form, whose identifiers stay.
    await page.keyboard.press("Escape");
    assert.equal(await form.locator(".authority-search").isVisible(), false);
    assert.equal(await form.isVisible(), true);
    await page.click("#mark-ref-new-add");
    await page.waitForFunction(() => /aufgenommen/.test(document.getElementById("mark-ref-status")?.textContent ?? ""));
    await page.click("#mark-apply");

    // In the panel a place is asked of the GND alone, and an entry that has the identifier already is named.
    services.asked.length = 0;
    await page.click("#column-register");
    await page.waitForFunction(() => /Bertha Probe Person, Bertha_Probe, GND 118540238, Wikidata Q5879/.test(document.getElementById("register-list")?.innerText.replace(/\s+/g, " ") ?? ""));
    const edit = async (/** @type {string} */ name) => {
      const row = page.locator("#register-list > li", { hasText: name });
      await row.hover();
      await row.locator(".register-edit").click();
    };
    await edit("Musterstadt an der Probe");
    const row = page.locator(".register-editing");
    await row.locator(".authority-open").click();
    assert.match(await row.locator(".authority-search .field-hint").innerText(), /Feld an lobid\.org\. /);
    await row.locator(".authority-query").fill("Wien");
    await row.locator(".authority-ask").click();
    await row.locator(".result").first().click();
    assert.equal(await row.locator('[data-field="gnd"]').inputValue(), "4066009-6");
    assert.deepEqual(services.asked, ["lobid.org Wien"]);
    await shot("authority-panel");
    await row.locator(".register-edit-save").click();
    await edit("Anna Muster");
    services.down = "www.wikidata.org";
    await row.locator(".authority-open").click();
    await row.locator(".authority-query").fill("Goethe");
    await row.locator(".authority-query").press("Enter");
    await row.locator(".result", { hasText: "118540238" }).click();
    assert.match(await row.innerText(), /118540238 steht jetzt im Eintrag, gehört aber schon zu „Bertha Probe“/);
    assert.match(await row.innerText(), /www\.wikidata\.org hat keine Antwort gegeben/, "one that fails hides no other");
    assert.ok(await fits("#register-list"));
    await shot("authority-failed");
    await row.locator(".register-edit-cancel").click();

    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => /Gespeichert in/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    const written = await page.evaluate(() => /** @type {any} */ (window).__disk.text("register.json"));
    const at = REGISTER.lastIndexOf("}", REGISTER.lastIndexOf("]")) + 1;
    const entry = `,\n    {\n      "type": "person",\n      "target": "Bertha_Probe",\n      "label": "Bertha Probe",\n      "gnd": "118540238",\n      "wikidata": "Q5879"\n    }`;
    const place = '"label": "Musterstadt an der Probe",\n      "gnd": "';
    assert.equal(written, (REGISTER.slice(0, at) + entry + REGISTER.slice(at)).replace(place, `${place}4066009-6`));
    assert.deepEqual(app.errors.filter((e) => !/ERR_FAILED|Failed to load/.test(e)), []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-06 the link dialog proposes the entry the spelling was linked to before, taken over by one key and written by the person alone, close names for a new spelling, and the panel finds an entry by the spellings of the text", { timeout: 90000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  // „Musterstadt“ names a person once and a place twice, so its places have to tell the two apart.
  const letter = LETTER.replace("<p>Bertha Probe", '<p>In <rs type="person" ref="Musterstadt">Musterstadts</rs> Haus: ANNA, MUSTERSTADT und Mustterstat, Zyx, <rs type="person" ref="Musterstadt">Musterstadt</rs>, <rs type="person" ref="Anna_Muster">Ennelin</rs>.</p>\n      <p>Bertha Probe');
  const app = await openEditor(browser, server.origin, { expected: [], prepare: (context) => disk(context, letter) });
  const { page } = app;
  const shot = async (/** @type {string} */ name) => {
    if (process.env.SHOTS) for (const [width, height] of [[1280, 800], [360, 740]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: join(process.env.SHOTS, `${name}-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  const link = async (/** @type {string} */ text) => {
    await selectText(page, text);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.waitForSelector("#mark-ref-proposals .result");
  };
  const proposed = () => page.locator("#mark-ref-linked").evaluate((e) => ({ heading: e.querySelector("h3")?.textContent, ids: [...e.querySelectorAll(".result")].map((b) => /** @type {HTMLElement} */ (b).dataset.id), text: /** @type {HTMLElement} */ (e).innerText.replace(/\s+/g, " ") }));
  try {
    await openLetter(page);
    await page.waitForTimeout(500);
    await link("ANNA");
    const known = await proposed();
    assert.equal(known.heading, "Diese Schreibung ist schon verknüpft");
    assert.deepEqual(known.ids, ["Anna_Muster"]);
    assert.match(known.text, /Anna Muster Alt\+Enter Person, Anna_Muster, 2-mal hier/);
    assert.equal(await page.locator("#mark-ref-status").innerText(), "Vorschlag: Anna Muster. Alt+Enter wählt ihn aus.");
    assert.equal(await page.evaluate(() => { const q = /** @type {HTMLInputElement} */ (document.activeElement); return q.value.slice(q.selectionStart ?? 0, q.selectionEnd ?? 0); }), "ANNA", "typing replaces the content of the search");
    assert.equal(await page.inputValue("#mark-ref"), "", "nothing is chosen by itself");
    assert.equal(await documentText(page), letter);
    await shot("linked-one");
    await page.keyboard.press("Alt+Enter");
    assert.equal(await page.inputValue("#mark-ref"), "Anna_Muster");
    assert.equal(await documentText(page), letter, "the key chooses and does not write");
    await page.keyboard.press("Enter");
    const once = letter.replace("ANNA", '<rs type="person" ref="Anna_Muster">ANNA</rs>');
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    assert.equal(await documentText(page), once);

    await link("MUSTERSTADT");
    const several = await proposed();
    assert.deepEqual(several.ids, ["Musterstadt", "Musterstadt"]);
    assert.match(several.text, /Hans von Musterstadt Alt\+Enter Person, .*1-mal hier, nächste Stelle: „.*Musterstadt.*“.*Musterstadt an der Probe Ort, .*2-mal hier, nächste Stelle: „/);
    await shot("linked-several");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    const twice = once.replace("MUSTERSTADT", '<rs type="place" ref="Musterstadt">MUSTERSTADT</rs>');
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    assert.equal(await documentText(page), twice);

    await link("Mustterstat");
    const close = await proposed();
    assert.equal(close.heading, "Ähnlich geschrieben");
    assert.ok(close.ids.includes("Musterstadt"));
    await shot("linked-close");
    // The search draws the lists again, after which the key still stands at the entry it takes.
    await page.waitForTimeout(400);
    assert.equal(await page.locator("#mark-dialog .result kbd").count(), 1, "no entry shows the key the status line names");
    await page.keyboard.press("Alt+Enter");
    assert.equal(await page.inputValue("#mark-ref"), "Musterstadt");
    await page.click("#mark-cancel");
    await link("Zyx");
    const recent = await proposed();
    assert.equal(recent.heading, "Zuletzt verknüpft");
    assert.deepEqual(recent.ids.slice(0, 2), ["Musterstadt", "Anna_Muster"]);
    await page.keyboard.press("Alt+Enter");
    assert.equal(await page.inputValue("#mark-ref"), "", "the key takes no entry that has nothing to do with the name");
    // Another query puts the proposals away, so the arrow keys and Enter take its own hit; the marked text brings them back.
    await page.fill("#mark-ref-query", "Anna");
    await page.waitForSelector("#mark-ref-registers .result");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#mark-ref"), "Anna_Muster");
    assert.equal(await page.locator("#mark-ref-linked").count(), 0);
    await page.fill("#mark-ref-query", "Zyx");
    assert.deepEqual((await proposed()).ids, recent.ids);
    await page.click("#mark-cancel");
    assert.equal(await documentText(page), twice);

    await page.click("#column-register");
    await page.fill("#register-search", "ennelín");
    await page.waitForFunction(() => document.querySelectorAll("#register-list > li").length === 1);
    assert.match((await rows(page))[0], /^Anna Muster Person, Anna_Muster, im Text „Ennelin“/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-06 the other documents of an opened folder propose entries as well, counted apart, and the open one is not counted twice", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const second = LETTER.replace("Brief mit Registerverweisen", "Zweiter Brief").replace(/<body>[^]*<\/body>/, '<body><p><rs type="person" ref="Anna_Muster">BERTHA PROBE</rs> und <rs type="person" ref="Anna_Muster">Anna</rs></p></body>');
  const first = LETTER.replace("Bertha Probe", "ANNA und Bertha Probe");
  const app = await openEditor(browser, server.origin, { expected: [], prepare: (context) => folderDisk(context, { "brief.xml": first, "zweiter.xml": second, "register.json": REGISTER }) });
  const { page } = app;
  const proposal = async (/** @type {string} */ text) => {
    await selectText(page, text);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    const shown = (await page.locator("#mark-ref-proposals").innerText()).replace(/\s+/g, " ");
    await page.click("#mark-cancel");
    return shown;
  };
  try {
    await page.click("#start-docs");
    await page.click("#docs-folder");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 2);
    await page.locator("#docs-list .doc-item", { hasText: "Brief mit Registerverweisen" }).click();
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt", null, { timeout: 15000 });
    await page.waitForTimeout(500);
    assert.equal(await proposal("Bertha Probe"), "Anna Muster Alt+Enter Person, Anna_Muster, 1-mal in Zweiter Brief");
    assert.equal(await proposal("ANNA"), "Anna Muster Alt+Enter Person, Anna_Muster, 2-mal hier, 1-mal in Zweiter Brief");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
});

test("TC-REG-03 TC-REG-04 a register file that is missing is named instead of a search without a hit", { timeout: 30000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const own = await readFile(join(REGISTER_EDITION, "edition", "edition.js"), "utf8");
  // An edition that serves no register of its own and relies on the file of the computer.
  const body = own.replace('      file: "data/register.json",\n', "");
  assert.notEqual(body, own);
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await disk(context);
      await context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body }));
    },
  });
  const { page } = app;
  try {
    await openLetter(page);
    await selectText(page, "Musterstadt</rs>", 0, "Musterstadt".length);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.waitForFunction(() => document.getElementById("mark-ref-status")?.textContent);
    assert.equal(await page.innerText("#mark-ref-status"), "Die Registerdatei register.json fehlt oder ist nicht geöffnet, deshalb gibt es hier nichts zu finden. Die Kennung lässt sich unten eintragen.");
    await page.click("#mark-cancel");
    await page.click("#column-register", { timeout: 5000 });
    await page.waitForFunction(() => document.getElementById("register-status")?.textContent, undefined, { timeout: 5000 });
    assert.match(await page.innerText("#register-status"), /^Die Registerdatei register\.json fehlt oder ist nicht geöffnet/);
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

test("TC-EDT-02 TC-EDT-07 a link that is removed and set again leaves the bytes of the file", { timeout: 60000 }, async () => {
  const server = await startServer(REGISTER_EDITION);
  const app = await openEditor(browser, server.origin, { expected: [], prepare: disk });
  const { page } = app;
  try {
    await openLetter(page);
    await page.click("#view-text");
    await page.locator(".cm-content .tv-mark .tv-mark").first().hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    await page.click("#mark-card-remove");
    assert.equal(await documentText(page), LETTER.replace('<rs type="place" ref="Musterstadt">Musterstadt</rs></rs>', "Musterstadt</rs>"));
    await page.click("#view-xml");
    await selectText(page, "Hans von Musterstadt</rs>", "Hans von ".length, "Musterstadt".length);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="link"]');
    await page.locator("#mark-dialog .result", { hasText: "Ort" }).click();
    await page.click("#mark-apply");
    await page.waitForSelector("#mark-dialog", { state: "hidden" });
    assert.equal(await documentText(page), LETTER);
  } finally {
    await app.close();
    await server.close();
  }
});
