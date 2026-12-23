// The core with the default edition of test/editions/default, which fills only name,
// product, storage key and schema: every other feature is off without an
// error, a TEI file from the computer opens, validates against TEI All and
// saves, and no request leaves the test server. An edition whose slots fail
// the check is named slot by slot, and the editor does not start.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { caretAfter, launch, offered, openEditor, openLetter, sameWrites, save, startServer, status } from "./harness.mjs";
import { DEFAULT } from "../serve.mjs";

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer(DEFAULT);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const POEM = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Ein Gedicht</title></titleStmt>
      <publicationStmt><p>Testdatei</p></publicationStmt>
      <sourceDesc><p>Für diese Prüfung geschrieben</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <lg>
        <l>Erste Zeile</l>
        <l>Zweite Zeile</l>
      </lg>
    </body>
  </text>
</TEI>
`;

test("an absent slot switches its feature off without an error: no actions, proposals, editor code or document list", async () => {
  const app = await openEditor(browser, server.origin, { expected: [], askCode: true });
  try {
    await app.page.waitForSelector("#start-open");
    assert.equal(await app.page.title(), "teiCrafter");
    // The header shows the wordmark once; the name of the editor stays the accessible name of the document switch.
    assert.ok((await app.page.locator("#doc-title").evaluate((el) => el.getBoundingClientRect().width)) <= 1, "the name of the editor stands beside the wordmark");
    assert.equal(await app.page.locator("#docs-button").getAttribute("aria-label") ?? (await app.page.textContent("#docs-button"))?.trim(), "teiCrafter");
    assert.ok(!(await offered(app.page, "#actions-button")), "the actions control is off");
    assert.ok(!(await offered(app.page, "#proposals-button")), "loading proposals is off");
    assert.ok(!(await offered(app.page, "#editor-button")), "the editor code is off");
    assert.ok(await app.page.isHidden("#start-docs"), "the document list offers no documents");
    assert.equal(await status(app.page), "");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("?doc= opens an XML file under data/ whatever its name ends in, and a refused address is named on the start page", async () => {
  const served = async (/** @type {import("playwright").BrowserContext} */ context) => {
    await context.route(`${server.origin}/data/gedicht.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: POEM }));
    // A name with spaces and an umlaut, as a file of a project may well be called.
    await context.route((url) => decodeURIComponent(url.pathname) === "/data/Seite 3 Kopie ü.tei.xml", (route) => route.fulfill({ status: 200, contentType: "application/xml", body: POEM.replace("Ein Gedicht", "Seite 3") }));
  };
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/gedicht.xml", expected: [], prepare: served });
  try {
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("gedicht.xml"), null, { timeout: 15000 });
    assert.equal(await app.text(), POEM);
    await app.page.goto(`${server.origin}/?doc=${encodeURIComponent("data/Seite 3 Kopie ü.tei.xml")}`);
    await app.page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("Seite 3 Kopie ü.tei.xml"), null, { timeout: 15000 });
    assert.match(/** @type {string} */ (await app.text()), /<title>Seite 3<\/title>/);
    for (const refused of ["data/../secret.xml", "elsewhere/gedicht.xml", "data/gedicht.txt", "data/a#b.xml", "data/a%2Fb.xml"]) {
      await app.page.goto(`${server.origin}/?doc=${encodeURIComponent(refused)}`);
      await app.page.waitForSelector("#start-note:not([hidden])");
      assert.match(/** @type {string} */ (await app.page.textContent("#start-note")), new RegExp(`„${refused.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}“.*nur eine XML-Datei unter data/`));
    }
    // An address the editor accepts but whose document does not exist leads back to the start page and says why.
    await app.page.goto(`${server.origin}/?doc=data/nichtda.xml`);
    await app.page.waitForSelector("#start-note:not([hidden])");
    assert.equal(await app.page.textContent("#start-note"), "Die Adresse nennt „data/nichtda.xml“. Dokument nicht geladen: Status 404.");
    // A server that answers a missing path with a page of its own and status 200 gives no document either.
    await app.page.route("**/data/nichtda.xml", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>\n<html><body>Startseite</body></html>" }));
    await app.page.goto(`${server.origin}/?doc=data/nichtda.xml`);
    await app.page.waitForFunction(() => /HTML-Seite und kein TEI-Dokument/.test(document.getElementById("start-note")?.textContent ?? ""));
    assert.equal(await app.page.locator(".cm-content").innerText().then((t) => t.includes("Startseite")), false);
    assert.equal(await app.page.evaluate(() => document.body.hasAttribute("data-empty")), true);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a TEI file of the computer opens, validates against TEI All and saves without an editor record", async () => {
  const bytes = Buffer.from(POEM, "utf8");
  const app = await openLetter(browser, server.origin, { bytes, name: "gedicht.xml", expected: [], askCode: true });
  try {
    assert.ok((await app.page.locator("#doc-title").evaluate((el) => el.getBoundingClientRect().width)) > 1, "an open document is named in the header");
    await app.page.click("#check-button");
    await app.page.waitForFunction(() => document.getElementById("valid-label")?.textContent !== "Prüfe …", null, { timeout: 60000 });
    assert.equal(await app.page.locator("#valid-label").textContent(), "TEI-konform", await status(app.page));
    // The caret after the first line of the poem; a space written there is all the edit.
    await caretAfter(app.page, "Erste Zeile");
    await app.page.keyboard.type(" ");
    await save(app.page, /^Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(POEM.replace("<l>Erste Zeile</l>", "<l>Erste Zeile</l> "), "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("an edition whose slots fail the check is named slot by slot, and the editor does not start", async () => {
  const broken = 'export default { name: "", actoins: "edition/actions.json", titleParts: "Titel" };\n';
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: (context) => context.route(`${server.origin}/edition/edition.js`, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: broken })),
  });
  try {
    await app.page.waitForSelector(".edition-problems");
    const shown = await app.page.locator(".edition-problems").innerText();
    for (const slot of ["name", "actoins", "titleParts"]) assert.ok(shown.includes(slot), `${slot} is named in: ${shown}`);
    // An edition that names no language is refused in English.
    assert.match(shown, /is not a known slot/);
    assert.match(shown, /is not a function/);
    assert.equal(await app.page.locator(".cm-editor").count(), 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
