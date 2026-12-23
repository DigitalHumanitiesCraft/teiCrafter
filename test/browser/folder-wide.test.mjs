// What reaches every document of an opened folder: the search over all of
// them (js/foldersearch.js), the places of a register entry
// (js/registerplaces.js) and its changes in one step (js/registerchange.js).
// The search runs on the trial edition test/editions/words with a folder and
// a table of letters added on the way to the browser, the register on
// test/editions/register, both with documents made up for the cases.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { folderPicker, launch, openEditor, save, started, startServer } from "./harness.mjs";
import { selection, unsavedDot } from "./scenario.mjs";

const WORDS = new URL("../editions/words/", import.meta.url);
const REGISTER = new URL("../editions/register/", import.meta.url);
const COMMENTS = new URL("../editions/comments/", import.meta.url);
const SLOTS = `
export default { ...base, folder: {}, words: { ...base.words, normalised: { attribute: "norm", letters: { "ſ": "s", "ů": "uo", "ŏ": "oe" }, searchLetters: { "ŏ": "o" } } } };
`;
/** @param {string} title @param {string} body */
const tei = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader><fileDesc><titleStmt><title>${title}</title></titleStmt><publicationStmt><p>Probe</p></publicationStmt><sourceDesc><p>Probe</p></sourceDesc></fileDesc></teiHeader>
  <text><body>${body}</body></text>
</TEI>
`;
const b64 = (/** @type {string} */ s) => Buffer.from(s, "utf8").toString("base64");

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * Opens an edition with a folder of files, its documents listed.
 * @param {URL} edition @param {Record<string, string>} files @param {(app: Awaited<ReturnType<typeof openEditor>>) => Promise<void>} body
 * @param {{ slots?: string, listed?: number, routes?: Record<string, string> }} [options] `slots` are added to the edition, `listed` counts the documents, and `routes` gives files of the site their text
 */
async function scene(edition, files, body, { slots = "", listed = Object.keys(files).filter((f) => f.endsWith(".xml")).length, routes = {} } = {}) {
  const server = await startServer(fileURLToPath(edition));
  const app = await openEditor(browser, server.origin, {
    expected: [],
    async prepare(context) {
      if (slots) {
        const source = (await readFile(new URL("edition/edition.js", edition), "utf8")).replace("export default {", "const base = {");
        await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: source + slots }));
      }
      for (const [path, body] of Object.entries(routes)) await context.route(`**/${path}`, (route) => route.fulfill({ contentType: path.endsWith(".js") ? "text/javascript" : "application/json", body }));
      await folderPicker(context, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b64(v)])));
    },
  });
  try {
    const { page } = app;
    await page.click("#start-docs");
    await page.click("#docs-folder");
    await page.waitForFunction((n) => document.querySelectorAll("#docs-list .doc-item").length === n, listed);
    await body(app);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
}

/** @param {import("playwright").Page} page @param {number} n @param {string} name */
async function open(page, n, name) {
  if (!(await page.isVisible("#docs-list"))) await page.click("#docs-button");
  await page.click(`#docs-list .doc-item >> nth=${n}`);
  await page.waitForFunction((x) => document.getElementById("doc-meta")?.textContent?.startsWith(x), name);
  await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt");
}
/** The groups of a list of places: title, number and the words found. @param {import("playwright").Page} page @param {string} root */
const groups = (page, root) =>
  page.$$eval(`${root} .hit-group`, (all) => all.map((g) => [...[...g.querySelectorAll(".hit-heading span")].map((s) => s.textContent), [...g.querySelectorAll("mark")].map((m) => m.textContent)]));
/** @param {import("playwright").Page} page @param {string} query @param {RegExp} said */
async function search(page, query, said) {
  await page.evaluate(() => void (/** @type {HTMLElement} */ (document.getElementById("search-status")).textContent = ""));
  await page.fill("#search-query", query);
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("search-status")?.textContent ?? ""), said.source);
}
/** Types at the start of the first text that reads `at`. @param {import("playwright").Page} page @param {string} at @param {string} text */
const insert = (page, at, text) =>
  page.evaluate(async ([a, t]) => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
    view.dispatch({ changes: { from: view.state.doc.toString().indexOf(a), insert: t }, userEvent: "input.type" });
  }, [at, text]);
const disk = (/** @type {import("playwright").Page} */ page, /** @type {string} */ path) => page.evaluate((p) => /** @type {any} */ (window).__folderRead(p), path);
const answer = (/** @type {import("playwright").Page} */ page, /** @type {string} */ label) => page.click(`#ask-dialog button:text-is("${label}")`);

const BOOK_A = tei("Buch A", `<p><lb n="1"/><w norm="Das">daſ</w> <w norm="Haus">huſ</w><pc>.</pc><lb n="2"/><w norm="Muster">můſ<lb n="3" break="no"/>ter</w> <w norm="Gott">gŏt</w> <w norm="Rat">rát</w></p>`);
const BOOK_B = tei("Buch B", `<p><lb n="1"/><w norm="ein">ein</w> <w norm="Haus">hus</w> <w norm="Haus"><hi rend="red">h</hi>uſ</w></p>`);

test("the search finds words in every document by their letters, their plain form and their reading, and opens a hit without losing work", { timeout: 60000 }, () =>
  scene(WORDS, { "a.xml": BOOK_A, "b.xml": BOOK_B }, async (app) => {
    const { page } = app;
    await open(page, 0, "a.xml");
    await page.keyboard.press("Control+Shift+F");
    assert.ok(await page.isVisible("#search-panel"));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "search-query");
    await search(page, "hus", /^3 Stellen in 2 Dokumenten/);
    assert.deepEqual(await groups(page, "#search-results"), [["Buch A", "1", ["huſ"]], ["Buch B", "2", ["hus", "huſ"]]]);
    await page.check("#search-exact");
    await page.waitForFunction(() => /^1 Stelle in 1 Dokument\./.test(document.getElementById("search-status")?.textContent ?? ""));
    assert.deepEqual(await groups(page, "#search-results"), [["Buch B", "1", ["hus"]]]);
    await page.uncheck("#search-exact");
    await search(page, "haus muoster", /^1 Stelle in 1 Dokument\./);
    // Marks never count, and the form for the search alone stands before that of the spelling.
    await search(page, "got rat", /^1 Stelle in 1 Dokument\./);
    await search(page, "goet", /^„goet“ kommt/);
    // The open document is searched as it stands in the editor, and a hit moves with the text typed before it.
    await insert(page, "daſ</w>", "x");
    await search(page, "xdas", /^1 Stelle/);
    await insert(page, "xdaſ</w>", "y");
    await page.click("#search-results .hit");
    const text = await app.text();
    const at = await selection(page);
    assert.equal(text.slice(at.from, at.to), "xdaſ");
    // Another document asks before the unsaved work goes.
    await search(page, "hus", /^3 Stellen/);
    await page.click("#search-results .hit-group >> nth=1 >> .hit >> nth=1");
    await page.waitForSelector("#ask-dialog[open]");
    await page.keyboard.press("Escape");
    assert.equal(await app.text(), text);
    await page.click("#search-results .hit-group >> nth=1 >> .hit >> nth=1");
    await page.click("#ask-actions button >> nth=-1");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("b.xml"));
    await page.waitForFunction(() => window.getSelection()?.toString().includes("uſ"));
    const there = await selection(page);
    assert.match((await app.text()).slice(there.from, there.to), /uſ$/);
  }, { slots: SLOTS }));

const LETTER = await readFile(new URL("data/brief.xml", REGISTER), "utf8");
const NAMES = await readFile(new URL("data/register.json", REGISTER), "utf8");
const SECOND = tei("Zweiter Brief", `<p>Von <rs type="person" ref=" Anna_Muster">Anne</rs> und <rs type="place" ref="Musterstadt">dort</rs>, Anna_Muster.</p>`).replaceAll("\n", "\r\n");
const FILES = { "brief.xml": LETTER.replace(/\r\n/g, "\n"), "register.json": NAMES, "zweiter.xml": SECOND };

/** Shows the places of an entry. @param {import("playwright").Page} page @param {string} name @param {RegExp} said */
async function places(page, name, said) {
  if (await page.isHidden("#register-panel")) await page.click("#column-register");
  if (await page.isVisible("#places-back")) await page.click("#places-back");
  await page.click(`#register-list > li:has-text("${name}") .register-places-button`);
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("places-status")?.textContent ?? ""), said.source);
}
/** @param {import("playwright").Page} page @param {string} id @param {string} yes */
async function change(page, id, yes) {
  await page.click("#places-change");
  await page.fill("#places-id", id);
  await page.keyboard.press("Enter");
  await answer(page, yes);
  // The step ends with the form put away or with the reason in it.
  await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("busy-dialog"))?.open) && (document.getElementById("places-form")?.hidden || document.getElementById("places-message")?.textContent));
}

test("an entry shows its places in every document, and a new identifier is written into all files and the open document in one step", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await page.click("#column-register");
    await page.waitForFunction(() => document.querySelector("#register-list > li:nth-child(4) .register-places-button")?.textContent === "3 Stellen");
    await insert(page, "Bertha Probe", "Neu ");
    await places(page, "Anna Muster", /^3 Stellen in 2 Dokumenten/);
    assert.deepEqual(await groups(page, "#places-list"), [["Brief mit Registerverweisen", "2", ["Anna", "Anna"]], ["Zweiter Brief", "1", ["Anne"]]]);
    assert.ok(await page.isHidden("#places-delete"), "an entry with places is not deleted");
    await change(page, "Anna_Neu", "Ändern");
    await page.waitForFunction(() => /^3 Stellen in 2 Dokumenten/.test((document.getElementById("places-status")?.textContent ?? "").replace(/^.*geändert\. /, "")));
    const linked = (/** @type {string} */ s) => s.replace('ref="Anna_Muster"', 'ref="Anna_Neu"').replace('target="Anna_Muster"', 'target="Anna_Neu"').replace('ref=" Anna_Muster"', 'ref=" Anna_Neu"');
    assert.equal(await disk(page, "brief.xml"), linked(FILES["brief.xml"]), "the file takes the links and not the unsaved work");
    assert.equal(await disk(page, "zweiter.xml"), linked(SECOND));
    assert.equal(await disk(page, "register.json"), NAMES.replace('"target": "Anna_Muster"', '"target": "Anna_Neu"'));
    assert.equal(await app.text(), linked(FILES["brief.xml"]).replace("Bertha Probe", "Neu Bertha Probe"));
    assert.equal(await unsavedDot(page), true, "the work not yet saved stays so");
    // An undo reaches nothing before the step, which would bring back what the other files no longer hold; the next save meets the file as the step left it.
    const now = await app.text();
    await page.click("#editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), now);
    await insert(page, "Neu Bertha", "Ganz ");
    await page.click("#editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), now, "what is typed after the step can be undone");
    await save(page, /^Gespeichert in brief\.xml/);
    assert.match(await disk(page, "brief.xml"), /Neu Bertha Probe/);
  }));

test("two entries become one after a question that names both, and an entry without places is deleted", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await places(page, "Hans von Musterstadt", /^1 Stelle /);
    await page.click("#places-change");
    await page.fill("#places-id", "Anna_Muster");
    await page.keyboard.press("Enter");
    const question = await page.locator("#ask-text").innerText();
    for (const part of ["Hans von Musterstadt", "Anna Muster", "1 Stelle"]) assert.ok(question.includes(part), part);
    await answer(page, "Zusammenlegen");
    await page.waitForFunction(() => /4 Stellen in 2 Dokumenten/.test(document.getElementById("places-status")?.textContent ?? ""));
    assert.deepEqual(JSON.parse(await disk(page, "register.json")).entries.map((/** @type {any} */ e) => e.label), ["Anna Muster", "Musterstadt an der Probe"]);
    assert.equal(await disk(page, "zweiter.xml"), SECOND, "a file without a link to the entry is not written");
    assert.match(await disk(page, "brief.xml"), /<rs type="person" ref="Anna_Muster">Hans von <rs type="place" ref="Musterstadt">/);
    // Without its links the entry can be deleted once the file says so too.
    for (const path of ["zweiter.xml"]) await page.evaluate(([p, t]) => /** @type {any} */ (window).__folderEdit(p, t), [path, SECOND.replace(/<rs type="place"[^>]*>dort<\/rs>/, "dort")]);
    await places(page, "Musterstadt an der Probe", /^2 Stellen in 1 Dokument\./);
    assert.ok(await page.isHidden("#places-delete"));
  }));

test("an undo after the step never writes the new identifier into the text", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    // A link set by hand just before, whose tags the undo would take away around the changed identifier.
    await insert(page, "Bertha Probe", '<rs type="person" ref="Anna_Muster">Sie</rs> ');
    await places(page, "Anna Muster", /^4 Stellen/);
    await change(page, "Bee", "Ändern");
    const now = await app.text();
    await page.click("#editor .cm-content");
    await page.keyboard.press("Control+z");
    assert.equal(await app.text(), now);
  }));

test("a document that came into the folder since it was opened counts, and a link without a kind keeps its entry", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await page.evaluate((t) => /** @type {any} */ (window).__folderEdit("neu.xml", t), tei("Neu", '<p><rs type="person" ref="Musterstadt">er</rs></p>'));
    await places(page, "Hans von Musterstadt", /^2 Stellen in 2 Dokumenten/);
    assert.deepEqual((await groups(page, "#places-list")).map((g) => g[0]), ["Brief mit Registerverweisen", "neu.xml"]);
    // The question names links that have the new identifier already though no entry has it.
    await page.click("#places-change");
    await page.fill("#places-id", "Hans_Beispiel");
    await page.keyboard.press("Enter");
    assert.match(await page.locator("#ask-text").innerText(), /1 Stelle nennt „Hans_Beispiel“ schon/);
    await page.keyboard.press("Escape");
    await page.evaluate((t) => /** @type {any} */ (window).__folderEdit("neu.xml", t), tei("Neu", '<p><rs ref="Musterstadt">er</rs></p>'));
    await places(page, "Hans von Musterstadt", /1 Stelle nennt die Kennung ohne gültige Art/);
    assert.ok(await page.isHidden("#places-tools"));
  }));

test("an entry no document names is deleted from the register file", { timeout: 60000 }, () =>
  scene(REGISTER, { ...FILES, "brief.xml": tei("Leer", "<p>Nichts</p>") }, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await places(page, "Hans von Musterstadt", /^Keine Stelle/);
    await page.click("#places-delete");
    await answer(page, "Löschen");
    await page.waitForFunction(() => document.getElementById("register-places")?.hidden);
    assert.deepEqual(JSON.parse(await disk(page, "register.json")).entries.map((/** @type {any} */ e) => e.label), ["Anna Muster", "Musterstadt an der Probe"]);
  }));

test("a file that cannot be written or changed meanwhile leaves every file and the editor as they were, and is named", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await places(page, "Anna Muster", /^3 Stellen/);
    await page.evaluate(() => /** @type {any} */ (window).__folderFail.push("register.json"));
    await change(page, "Anna_Neu", "Ändern");
    assert.match(await page.locator("#places-message").innerText(), /Keine Datei wurde geändert\..*register\.json/);
    for (const [path, text] of Object.entries(FILES)) assert.equal(await disk(page, path), text, path);
    assert.equal(await app.text(), FILES["brief.xml"]);
    // Another program gives the second document one more link.
    await page.evaluate(() => /** @type {any} */ (window).__folderFail.pop());
    const more = SECOND.replace("</p></body>", '<rs type="person" ref="Anna_Muster">sie</rs></p></body>');
    await page.evaluate((t) => /** @type {any} */ (window).__folderEdit("zweiter.xml", t), more);
    await page.click("#places-cancel");
    await change(page, "Anna_Neu", "Ändern");
    assert.match(await page.locator("#places-message").innerText(), /seit der Anzeige geändert/);
    assert.equal(await disk(page, "zweiter.xml"), more);
    assert.equal(await disk(page, "register.json"), NAMES);
    // The step works once the places are read again, and the file rolled back before is still known.
    await places(page, "Anna Muster", /^4 Stellen/);
    await change(page, "Anna_Neu", "Ändern");
    assert.match(await disk(page, "register.json"), /Anna_Neu/);
    await insert(page, "Bertha Probe", "Neu ");
    await save(page, /^Gespeichert in brief\.xml/);
  }));

const linkedNew = (/** @type {string} */ s) => s.replaceAll('"Anna_Muster"', '"Anna_Neu"').replaceAll('" Anna_Muster"', '" Anna_Neu"');

test("a change the browser was closed in is said when the folder is opened again, and doing it again completes every file", { timeout: 90000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    page.on("dialog", (d) => d.accept());
    await open(page, 0, "brief.xml");
    await places(page, "Anna Muster", /^3 Stellen/);
    await page.evaluate(() => /** @type {any} */ (window).__folderHang.push("zweiter.xml"));
    await page.click("#places-change");
    await page.fill("#places-id", "Anna_Neu");
    await page.keyboard.press("Enter");
    await answer(page, "Ändern");
    await page.waitForFunction(() => "brief.xml" in /** @type {any} */ (window).__folderWrites);
    await page.evaluate(() => /** @type {any} */ (window).__folderKeep());
    await page.reload();
    await started(page);
    assert.equal(await disk(page, "zweiter.xml"), SECOND, "the folder stands as the browser left it");
    await page.click("#start-docs");
    assert.ok(await page.isHidden("#docs-folder-unfinished"));
    await page.click("#docs-folder");
    await page.waitForFunction(() => !document.getElementById("docs-folder-unfinished")?.hidden);
    const said = await page.locator("#docs-folder-unfinished").innerText();
    for (const part of ["„Anna Muster“ (Anna_Muster)", "1 von 3 Dateien", "die Kennung „Anna_Neu“"]) assert.ok(said.includes(part), said);
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 2);
    await open(page, 0, "brief.xml");
    await places(page, "Anna Muster", /^1 Stelle /);
    await change(page, "Anna_Neu", "Ändern");
    for (const path of ["brief.xml", "zweiter.xml"]) assert.equal(await disk(page, path), linkedNew(FILES[/** @type {"brief.xml"} */ (path)]), path);
    assert.match(await disk(page, "register.json"), /"Anna_Neu"/);
    await page.waitForFunction(() => document.getElementById("docs-folder-unfinished")?.hidden);
  }));

test("a damaged file beside the documents keeps every entry as it is, and is named with what to do about it", { timeout: 60000 }, () =>
  scene(REGISTER, FILES, async (app) => {
    const { page } = app;
    await open(page, 0, "brief.xml");
    await page.evaluate(() => /** @type {any} */ (window).__folderEdit("alt.xml", '<TEI><p><rs type="person" ref="Anna_Muster">sie</p></TEI>'));
    await places(page, "Anna Muster", /alt\.xml hat einen Fehler .* außerhalb des Ordners .* Öffne danach die Stellen neu/);
    assert.ok(await page.isHidden("#places-tools"));
    await page.evaluate(() => /** @type {any} */ (window).__folderEdit("alt.xml", "<TEI><p>sie</p></TEI>"));
    await places(page, "Anna Muster", /^3 Stellen in 2 Dokumenten\.$/);
    assert.ok(await page.isVisible("#places-tools"));
  }));

const SHEET = `
export default { ...base, facsimileZones: { lineBreak: "lb", type: ["Line"], kinds: [{ type: "Drawing", subtype: ["plant"], label: "Pflanzen", style: "dash-dot" }] }, attached: {
  label: "Bilder", file: "bilder.xml", entry: "object", zone: "corresp", word: "w",
  kinds: [{ name: "Pflanze", label: "Pflanzen", list: { element: "listObject" }, zones: { type: "Drawing", subtype: "plant" }, id: "plant_{number}",
    template: ['<object corresp="#{zone}" xml:id="{id}">', "<head></head>", '<note type="relation" n="#from() #to()"></note>', "</object>"],
    fields: [{ label: "Titel", element: "head" }],
    passage: { element: "note", attributes: { type: "relation" }, attribute: "n", form: "#from({first}) #to({last})" } }],
} };
`;
const PICTURES = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0"><standOff><listObject>
  <object corresp="#z1" xml:id="plant_1"><head>Rose</head><note type="who"><rs type="person" ref="Anna_Muster">Anna</rs></note><note type="relation" n="#from(w1) #to(w1)"></note></object>
</listObject></standOff></TEI>
`.replaceAll("\n", "\r\n");

const DRAWN = FILES["brief.xml"]
  .replace("  <text>", '  <facsimile><surface xml:id="s1" ulx="0" uly="0" lrx="100" lry="100"><graphic url="seite.png" width="100px" height="100px"/><zone xml:id="z1" type="Drawing" subtype="plant" points="10,10 40,10 40,40 10,40"/></surface></facsimile>\n  <text>')
  .replace("<body>", '<body>\n      <pb n="1" facs="#s1"/>')
  .replace("Bertha Probe", '<w xml:id="w1">Bertha</w> Probe');

test("the attached document takes the change in its file and as it stands open, and its unsaved work stays unsaved", { timeout: 60000 }, () =>
  scene(REGISTER, { ...FILES, "brief.xml": DRAWN, "bilder.xml": PICTURES }, async (app) => {
    const { page } = app;
    const attachedText = () =>
      page.evaluate(async () => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const { attachedOf, companionText } = await import("./core/js/companions.js");
        const state = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))))?.state;
        return companionText(/** @type {any} */ (attachedOf(state)));
      });
    await open(page, 0, "brief.xml");
    await page.click("#image-sheet-button");
    // The folder gives no image of the page, so the entry is reached through its passage.
    await page.locator("#editor .cm-line", { hasText: "Bertha" }).click();
    await page.keyboard.press("Home");
    for (let i = 0; i < 24; i++) await page.keyboard.press("ArrowRight");
    await page.click('#image-sheet [data-focus="z1"]');
    await page.locator("#image-sheet").getByLabel("Titel", { exact: true }).fill("Heckenrose");
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.getElementById("tei-save")?.hasAttribute("data-unsaved"));
    await places(page, "Anna Muster", /^4 Stellen in 3 Dokumenten/);
    await change(page, "Anna_Neu", "Ändern");
    assert.equal(await page.locator("#places-message").innerText().catch(() => ""), "");
    assert.equal(await disk(page, "bilder.xml"), linkedNew(PICTURES), "the file takes the link and not the unsaved title");
    assert.equal(await attachedText(), linkedNew(PICTURES).replace("Rose", "Heckenrose"));
    assert.equal(await unsavedDot(page), true);
    await save(page, /^Gespeichert/, { state: false });
    assert.equal(await disk(page, "bilder.xml"), linkedNew(PICTURES).replace("Rose", "Heckenrose"));
    assert.equal(await unsavedDot(page), false);
    // Without unsaved work the file stays saved through the next change, and a save after it meets no other state.
    await change(page, "Anna_Muster", "Ändern");
    assert.equal(await unsavedDot(page), false);
    assert.equal(await disk(page, "bilder.xml"), PICTURES.replace("Rose", "Heckenrose"));
  }, { slots: SHEET, listed: 2 }));

/** The comments edition with the register of the other one, so both contents stand in the right column. */
const WITH_REGISTER = `
import register from "./register-edition.js";
export default { ...base, actions: "edition/actions.json", registers: register.registers };
`;
const GARDEN = Object.fromEntries(await Promise.all(["garten.xml", "garten.app.xml", "wetter.xml", "wetter.app.xml"].map(async (n) => [n, (await readFile(new URL(`data/${n}`, COMMENTS), "utf8")).replace(/\r\n/g, "\n")])));

test("a comment being written, an open note, an acceptance and the faults a document came with outlast the search and a change of the register", { timeout: 90000 }, async () => {
  const files = {
    ...GARDEN,
    // Accepted, with a link into the register and a comment whose passage was missing when it came.
    "garten.xml": GARDEN["garten.xml"].replace("  </teiHeader>", '    <revisionDesc status="approved"><change when="2026-12-01" status="approved">Geprüft</change></revisionDesc>\n  </teiHeader>').replace('<w xml:id="g32">Nachbarin</w>', '<rs type="person" ref="Anna_Muster"><w xml:id="g32">Nachbarin</w></rs>'),
    "garten.app.xml": GARDEN["garten.app.xml"].replace("    </listApp>", '      <app from="#start_g9" to="#end_g9" type="sache">\n        <note xml:lang="de">Ohne Stelle. (AB)</note>\n      </app>\n    </listApp>'),
    "register.json": NAMES,
  };
  await scene(COMMENTS, files, async (app) => {
    const { page } = app;
    await open(page, 0, "garten.xml");
    const state = () => page.evaluate(() => [document.getElementById("doc-state-label")?.textContent, document.getElementById("doc-state-detail")?.textContent]);
    const accepted = await state();
    assert.equal(accepted[0], "Abgenommen");
    const faults = () => page.locator("#xml-status").innerText();
    await page.waitForFunction(() => /start_g9/.test(document.getElementById("xml-status")?.textContent ?? ""));
    const select = (/** @type {string} */ id) =>
      page.evaluate(async (id) => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
        const doc = view.state.doc.toString();
        const from = doc.indexOf(">", doc.indexOf(`xml:id="${id}"`)) + 1;
        view.dispatch({ selection: { anchor: from, head: doc.indexOf("</w>", from) }, userEvent: "select" });
        view.focus();
      }, id);
    await page.click("#column-comments");
    await select("g16");
    await page.click("#apparatus-button");
    await page.fill("#comment-writer", "EF");
    await page.fill("#comment-text-0", "Noch offen");
    await page.click("#comment-keep");
    await page.waitForFunction(() => /** @type {any} */ (window).__folderWrites["garten.work.json"]?.includes("Noch offen"));
    const note = await disk(page, "garten.work.json");
    await select("g17");
    await page.click("#apparatus-button");
    await page.selectOption("#comment-form-type", "sache");
    await page.fill("#comment-text-0", "Halber Satz");
    // To the search and back, each with what was typed there.
    await page.click("#column-search");
    await search(page, "miete", /^1 Stelle in 1 Dokument/);
    await page.click("#column-comments");
    assert.ok(await page.isHidden("#search-panel"));
    assert.equal(await page.inputValue("#comment-text-0"), "Halber Satz");
    await page.click("#column-search");
    assert.ok(await page.isHidden("#comment-panel"));
    assert.equal(await page.inputValue("#search-query"), "miete");
    assert.equal((await groups(page, "#search-results")).length, 1);
    await places(page, "Anna Muster", /^1 Stelle in 1 Dokument/);
    await change(page, "Anna_Neu", "Ändern");
    assert.equal(await disk(page, "garten.xml"), linkedNew(files["garten.xml"]));
    assert.equal(await disk(page, "garten.work.json"), note);
    assert.equal(await disk(page, "garten.app.xml"), files["garten.app.xml"]);
    assert.equal(await unsavedDot(page), false);
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt" && /start_g9/.test(document.getElementById("xml-status")?.textContent ?? ""));
    assert.deepEqual(await state(), accepted);
    assert.doesNotMatch(await faults(), /Seit dem Öffnen/);
    await page.click("#column-comments");
    assert.equal(await page.inputValue("#comment-text-0"), "Halber Satz");
    await page.click("#comment-enter");
    await save(page, /^Gespeichert/, { state: false });
    assert.match(await disk(page, "garten.app.xml"), /Halber Satz \(EF\)/);
    assert.match(await disk(page, "garten.xml"), /ref="Anna_Neu"/);
  }, {
    slots: WITH_REGISTER,
    listed: 2,
    routes: { "edition/actions.json": await readFile(new URL("edition/actions.json", REGISTER), "utf8"), "data/register.json": NAMES, "edition/register-edition.js": await readFile(new URL("edition/edition.js", REGISTER), "utf8") },
  });
});
