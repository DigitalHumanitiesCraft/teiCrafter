// The example edition under docs/ (TC-EDN-08): a poem whose edition chooses
// lg, l and persName and shows nothing else, neither an action, a field, a
// completion nor a further element, and whose name points into the persons
// of its own standOff. A visitor of the same editor opens a TEI file of their
// own, which is checked against TEI All and keeps every element it holds.
// The edition speaks English, the default of the core.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { DOCS } from "../serve.mjs";
import { launch, openEditor, openLetter, sameWrites, save, startServer } from "./harness.mjs";
import { caretAt, editorText, selectText, validate } from "./scenario.mjs";

const POEM = await readFile(join(DOCS, "data", "wordsworth-song.tei.xml"));

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer(DOCS);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** The entries of the open action menu a person sees. @param {import("playwright").Page} page */
const menuEntries = (page) => page.locator("#actions button[role='menuitem']:visible").allInnerTexts();

/** The labels of the open completion list. @param {import("playwright").Page} page */
const completions = (page) => page.locator(".cm-tooltip-autocomplete li .cm-completionLabel").allInnerTexts();

test("TC-EDN-08 the poem edition offers lg, l and persName and nothing else, and its name points into the persons of the document", async () => {
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    const { page } = app;
    // The document list offers the poem, which opens without open work and valid against TEI All.
    await page.click("#start-docs");
    assert.deepEqual(await page.locator(".doc-item").allInnerTexts(), ["Song (She dwelt among th’ untrodden ways)\nwordsworth-song"], "a poem without page breaks names no count of pages");
    assert.ok(await page.isHidden("#new-doc"), "no new document from a template the poem does not use");
    await page.locator(".doc-item").click();
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("wordsworth-song.tei.xml"));
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Checking …");
    assert.equal(await editorText(page), POEM.toString("utf8"));
    assert.equal(await validate(page), "TEI conformant");
    assert.equal(await page.locator("#work-label").textContent(), "No open spots", "the name in the standOff is a register entry and no open work");
    for (const id of ["proposals-button", "editor-button"]) assert.ok(await page.isHidden(`#${id}`), `${id} stays off`);

    // XML view: the menu offers the three actions and no further element.
    await selectText(page, "Beside the springs of Dove,");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.deepEqual(await menuEntries(page), ["Stanza", "Verse line", "Person"]);
    assert.equal(await page.locator("#actions [data-other]").count(), 0);
    await page.keyboard.press("Escape");

    // Completion after "<" names the three elements of the registry.
    await caretAt(page, "<l n=\"2\">");
    await page.keyboard.press("Enter");
    await page.keyboard.type("<");
    await page.waitForSelector(".cm-tooltip-autocomplete");
    assert.deepEqual((await completions(page)).sort(), ["l", "lg", "persName"]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), POEM.toString("utf8"));

    // The actions dialog lists the same three.
    await page.click("#actions-button");
    assert.deepEqual((await page.locator("#actions-list li").allInnerTexts()).map((t) => /<(\w+)>/.exec(t)?.[1]), ["lg", "l", "persName"]);
    await page.keyboard.press("Escape");

    // Text view: only the person is an action, and the only mark is Lucy, whose card names her.
    await page.click("#view-text");
    await selectText(page, "Beside the springs of Dove,");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.deepEqual(await menuEntries(page), ["Person"]);
    await page.keyboard.press("Escape");
    const marks = page.locator(".cm-content .tv-mark");
    assert.equal(await marks.count(), 1);
    await marks.hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    assert.equal(await page.locator("#mark-card-title").innerText(), "Person");
    assert.match(await page.locator("#mark-card-detail").innerText(), /Lucy/);

    // Changing it opens one field, the reference, whose register is the listPerson of the document.
    await page.click("#mark-card-change");
    assert.equal(await page.locator("#mark-fields > .field-box").count(), 1);
    await page.fill("#mark-ref-query", "Luc");
    await page.waitForSelector("#mark-ref-register-persons .result");
    assert.deepEqual(await page.locator("#mark-ref-register-persons .result").allInnerTexts().then((t) => t.map((s) => s.split("\n")[0])), ["Lucy"]);
    // A search without a hit says so in the status line, at once and without an empty list.
    await page.fill("#mark-ref-query", "Wordsworth");
    await page.waitForFunction(() => document.getElementById("mark-ref-status")?.textContent === "No matches for “Wordsworth” in Persons of the document.", null, { timeout: 3000 });
    assert.equal(await page.locator("#mark-ref-registers .result, #mark-ref-registers .results-heading").count(), 0);
    await page.fill("#mark-ref-query", "Luc");
    await page.waitForSelector("#mark-ref-register-persons .result");
    assert.equal(await page.locator("#mark-ref-status").innerText(), "");
    await page.click("#mark-cancel");
    assert.equal(await editorText(page), POEM.toString("utf8"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

const VISITOR = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Ein Brief</title></titleStmt>
      <publicationStmt><p>Testdatei</p></publicationStmt>
      <sourceDesc><p>Für diese Prüfung geschrieben</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <p>Aus <placeName ref="#graz">Graz</placeName> schreibt <hi rend="italic">sie</hi> am Abend.</p>
    </body>
  </text>
</TEI>
`;

test("TC-EDN-03 in the example edition a TEI file of a visitor is checked against TEI All, and its elements outside the edition stay shown and saved as they were", async () => {
  const bytes = Buffer.from(VISITOR, "utf8");
  const app = await openLetter(browser, server.origin, { bytes, name: "brief.xml", expected: [] });
  try {
    const { page } = app;
    assert.equal(await validate(page), "TEI conformant");
    await page.click("#view-text");
    // Each element the edition does not know is drawn, and its card names it and leaves it as it is.
    for (const name of ["placeName", "hi"]) {
      const mark = page.locator(`.cm-content .tv-mark.tv-el-${name}`);
      assert.equal(await mark.count(), 1, name);
      await mark.hover();
      await page.waitForSelector("#mark-card:not([hidden])");
      assert.equal(await page.locator("#mark-card-title").innerText(), name);
      assert.ok(await page.isHidden("#mark-card-change"), `${name} cannot be changed through an edition that does not describe it`);
      await page.mouse.move(0, 0);
      await page.waitForSelector("#mark-card[hidden]", { state: "attached" });
    }
    await caretAt(page, "am Abend.");
    await page.keyboard.type("heute ");
    await save(page, /^Saved to/);
    sameWrites(await app.writes(), [Buffer.from(VISITOR.replace("</hi> am Abend", "</hi> heute am Abend"), "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
