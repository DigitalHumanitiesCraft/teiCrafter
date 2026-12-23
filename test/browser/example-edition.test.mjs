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
import { launch, openEditor, openLetter, press, sameWrites, save, startServer } from "./harness.mjs";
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
    assert.deepEqual(await menuEntries(page), ["Stanza", "Verse line", "Person", "Verse line: 2", "Stanza: not set"]);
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
    await press(page, "#actions-button");
    assert.deepEqual((await page.locator("#actions-list li").allInnerTexts()).map((t) => /<(\w+)>/.exec(t)?.[1]), ["lg", "l", "persName"]);
    await page.keyboard.press("Escape");

    // Text view: only the person is an action, beside the line and the stanza that stand around the text, and the only mark is Lucy, whose card names her.
    await page.click("#view-text");
    await selectText(page, "Beside the springs of Dove,");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.deepEqual(await menuEntries(page), ["Person", "Verse line: 2", "Stanza: not set"]);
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
    // The hits of the query before leave with the first letter of the next, so no key links one of them.
    const stale = await page.evaluate(() => {
      const query = /** @type {HTMLInputElement} */ (document.getElementById("mark-ref-query"));
      query.value = "W";
      query.dispatchEvent(new Event("input", { bubbles: true }));
      return document.querySelectorAll("#mark-ref-registers .result").length;
    });
    assert.equal(stale, 0);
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

test("TC-EDT-13 the stanza around the caret gets its attribute in the text view, changes only its tag in one undo step, and loses it again", async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/wordsworth-song.tei.xml", expected: [] });
  try {
    const { page } = app;
    const poem = POEM.toString("utf8");
    const rhymed = poem.replace('<lg type="stanza">', '<lg type="stanza" rhyme="abab">');
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("wordsworth-song.tei.xml"));
    await page.click("#view-text");
    const choose = async (/** @type {string} */ entry) => {
      await caretAt(page, "springs of Dove", 3);
      await page.keyboard.press("Control+.");
      await page.waitForSelector("#actions:not([hidden])");
      assert.ok(await page.isHidden("#actions-quote"), "a caret quotes nothing");
      assert.ok(await page.locator("#actions [data-action='person']").isDisabled(), "a caret holds no text to mark");
      await page.locator("#actions [data-around='stanza']", { hasText: entry }).click();
      await page.waitForSelector("#mark-dialog[open]");
    };
    await choose("Stanza: not set");
    assert.match(await page.locator("#mark-text").innerText(), /^She dwelt .* very few to love\.$/);
    await page.fill("#mark-rhyme", "abab");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), rhymed);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), poem);
    await page.keyboard.press("Control+y");
    await choose("Stanza: abab");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), rhymed, "applied without a change nothing is written");
    await choose("Stanza: abab");
    await page.fill("#mark-rhyme", "abcb");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), rhymed.replace("abab", "abcb"));
    await choose("Stanza: abcb");
    await page.fill("#mark-rhyme", "");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), poem);
    // A click while reading opens no menu.
    await page.locator(".cm-line", { hasText: "Beside the springs" }).click();
    await page.waitForTimeout(200);
    assert.ok(await page.isHidden("#actions"));
    // A selection across markup is refused with its reason, and the stanza around it stays offered.
    await page.click("#view-xml");
    const person = poem.slice(poem.lastIndexOf("<persName"), poem.lastIndexOf("</persName>") + 11);
    await selectText(page, person, 0, person.length - 3);
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.notEqual(await page.locator("#actions-note").innerText(), "");
    assert.ok(await page.locator("#actions [data-action='person']").isDisabled());
    assert.ok(await page.locator("#actions [data-around='stanza']").isEnabled());
    await page.keyboard.press("Escape");
    // F8 on a person without a reference names the way to its card in the XML view, although a stanza stands around it.
    await caretAt(page, " ref=\"#lucy\"");
    await selectText(page, " ref=\"#lucy\"");
    await page.keyboard.press("Delete");
    await page.keyboard.press("F8");
    await page.waitForSelector("#actions-note:not([hidden])");
    assert.match(await page.locator("#actions-note").innerText(), /text view/i);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a menu that is open while the view changes keeps its entries in step with the selection and the focus", async () => {
  const app = await openLetter(browser, server.origin, { bytes: POEM, name: "wordsworth-song.tei.xml", expected: [] });
  try {
    const { page } = app;
    await caretAt(page, "springs of Dove", 3);
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    const person = page.locator("#actions [data-action='person']");
    assert.ok(await person.isDisabled());
    // The button alone is pressed, without the pointer that would close the menu first.
    await page.evaluate(() => document.getElementById("view-text")?.click());
    await page.waitForFunction(() => !document.querySelector("#actions [data-action='line']"));
    if (await page.isVisible("#actions")) {
      assert.ok(await person.isDisabled(), "a caret still holds no text to mark");
      assert.ok(await page.evaluate(() => document.getElementById("actions")?.contains(document.activeElement)), "the focus stays in the menu");
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

const ROWS = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>An account</title></titleStmt>
      <publicationStmt><p>Test file</p></publicationStmt>
      <sourceDesc><p>Written for this check</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <table>
        <row><cell>Tea</cell><cell>2</cell></row>
        <row n='2'><cell>Salt</cell><cell>5</cell></row>
      </table>
    </body>
  </text>
</TEI>
`.replace(/\n/g, "\r\n");

test("TC-EDT-13 an entry that wraps nothing sets the attribute of a table row from a selection over its cells, by its letter, and is refused outside a row", async () => {
  const registry = { actions: [{ id: "booking", label: "Booking", key: "b", element: "row", wraps: false, attributes: [{ name: "ana", label: "Kind", values: [{ value: "#sale", label: "Sale" }] }], views: ["xml", "text"], enabled: true }] };
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(ROWS, "utf8"), name: "account.xml", expected: [],
    prepare: (/** @type {import("playwright").Page} */ page) => page.route("**/edition/actions.json", (route) => route.fulfill({ json: registry })),
  });
  try {
    const { page } = app;
    await page.click("#view-text");
    const row = "<row n='2'><cell>Salt</cell><cell>5</cell></row>";
    await selectText(page, row, row.indexOf("Salt"), row.indexOf("5") + 1 - row.indexOf("Salt"));
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.deepEqual(await menuEntries(page), ["Booking: not set"]);
    await page.keyboard.press("b");
    await page.waitForSelector("#mark-dialog[open]");
    await page.fill("#mark-ana", "Sale");
    await page.click("#mark-apply");
    const marked = ROWS.replace("<row n='2'>", "<row n='2' ana=\"#sale\">");
    assert.equal(await editorText(page), marked);
    await caretAt(page, "Salt", 1);
    await page.keyboard.press("Control+.");
    assert.deepEqual(await menuEntries(page), ["Booking: Sale"]);
    await page.keyboard.press("b");
    await page.waitForSelector("#mark-dialog[open]");
    await page.fill("#mark-ana", "");
    await page.click("#mark-apply");
    assert.equal(await editorText(page), ROWS);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), marked);
    await save(page, /^Saved to/);
    sameWrites(await app.writes(), [Buffer.from(marked, "utf8")]);
    // In the header no row stands around the caret.
    await page.click("#view-xml");
    await selectText(page, "Test file");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.equal(await page.locator("#actions-note").innerText(), "No action applies at this place.");
    await page.keyboard.press("b");
    await page.waitForFunction(() => /does not stand inside a <row>/.test(document.getElementById("xml-status")?.textContent ?? ""));
    assert.equal(await editorText(page), marked);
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

/** Opens the poem from the document list. @param {import("playwright").Page} page */
async function openPoem(page) {
  await page.click("#start-docs");
  await page.locator(".doc-item").click();
  await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("wordsworth-song.tei.xml"));
  await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Checking …");
}

test("the start page shows no workspace before it appears, no lone switcher beside the wordmark, a search without a hit and the reason a file was refused", async () => {
  const UTF16 = Buffer.from(POEM.toString("utf8"), "utf16le");
  const app = await openEditor(browser, server.origin, {
    bytes: UTF16,
    name: "song.xml",
    expected: [],
    // Records every moment the workspace is drawn while no document is open, from the first mutation of the page on.
    prepare: (context) =>
      context.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__flash = 0;
        const look = () => {
          const space = document.getElementById("workspace");
          if (space && !document.getElementById("doc-meta")?.textContent && getComputedStyle(space).display !== "none") w.__flash++;
        };
        new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true });
      }),
  });
  try {
    const { page } = app;
    await page.waitForSelector("#start:not([hidden])");
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__flash), 0, "the empty workspace was drawn before the start page");
    // The name of the editor equals the wordmark, so the switcher shows nothing and is not in the order of the tab key.
    const box = await page.locator("#docs-button").boundingBox();
    assert.ok(!box || box.width <= 1, `the switcher stands beside the wordmark, ${JSON.stringify(box)}`);
    assert.equal(await page.getAttribute("#docs-button", "tabindex"), "-1");
    await page.click("#start-docs");
    await page.fill("#docs-query", "zzqqxx");
    assert.equal(await page.locator("#docs-list .docs-none").innerText(), "No document matches the search and the filters.");
    await page.keyboard.press("Escape");
    // A file the editor refuses names its reason where the person looks, on the start page, in a live region.
    await page.click("#start-open");
    await page.waitForFunction(() => !!document.getElementById("start-note")?.textContent, null, { timeout: 5000 }).catch(() => {});
    assert.match(await page.locator("#start-note").innerText(), /^Not opened: song\.xml is encoded in UTF-16LE/);
    assert.ok(await page.isVisible("#start-note"));
    assert.equal(await page.getAttribute("#start-note", "role"), "status");
    assert.ok(await page.isVisible("#start"), "the start page gave way to a refused file");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("on a phone the footer of the start page stands at the bottom of the screen", async () => {
  const app = await openEditor(browser, server.origin, { expected: [], device: { viewport: { width: 360, height: 740 } } });
  try {
    await app.page.waitForSelector("#start:not([hidden])");
    const footer = await app.page.locator(".app-footer").boundingBox();
    assert.ok(footer && Math.abs(footer.y + footer.height - 740) <= 1, `the footer ends at ${footer && footer.y + footer.height}`);
  } finally {
    await app.close();
  }
});

test("in the poem the texts of the interface are English and plain: the source, the check, the views of an action and the way out of the editor", async () => {
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    const { page } = app;
    await openPoem(page);
    assert.equal(await page.getAttribute(".cm-content", "aria-label"), "TEI source");
    await press(page, "button[aria-label='How this comes about: Check']");
    const explained = String(await page.evaluate(() => document.querySelector(".explain-text:popover-open")?.textContent));
    assert.match(explained, /follows the TEI schema TEI All \(P5 4\.11\.0\)/);
    assert.doesNotMatch(explained, /libxml2/);
    await page.keyboard.press("Escape");
    await press(page, "#keys-button");
    const rows = await page.evaluate(() => [...document.querySelectorAll("#keys-list dt")].map((dt) => `${[...dt.querySelectorAll("kbd")].map((k) => k.textContent).join(" ")} = ${dt.nextElementSibling?.textContent}`));
    for (const row of ["S = Stanza, only in the XML view", "V = Verse line, only in the XML view", "Esc Tab = Leaves the editor: first Esc, then Tab"]) assert.ok(rows.includes(row), `missing: ${row}\n${rows.join("\n")}`);
    assert.ok(!rows.some((r) => r.includes("view.")), rows.join("\n"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("Ctrl+. puts the focus on the first entry, and an open menu keeps the card of a mark closed, so the card never covers it", async () => {
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    const { page } = app;
    await openPoem(page);
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    // The stanzas stand apart, by a line class alone.
    assert.equal(await page.locator(".cm-content .cm-line.tv-group-start").count(), 2);
    await selectText(page, "Maid");
    await page.keyboard.press("Control+.");
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Person", null, { timeout: 5000 }).catch(() => {});
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Person");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#mark-dialog[open]");
    await page.click("#mark-cancel");

    const mark = page.locator(".cm-content .tv-mark");
    await mark.hover();
    await page.waitForSelector("#mark-card:not([hidden])");
    await selectText(page, "Beside the springs");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    assert.ok(await page.isHidden("#mark-card"), "the card stays open beside the menu");
    await mark.hover();
    await page.waitForTimeout(600);
    assert.ok(await page.isHidden("#mark-card"), "the card opened over the menu");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("after acceptance no explanation of the open spots stands alone beside the badge", async () => {
  const app = await openEditor(browser, server.origin, { expected: [] });
  try {
    const { page } = app;
    await openPoem(page);
    assert.equal(await validate(page), "TEI conformant");
    await page.waitForSelector("#accept:not([hidden])");
    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("doc-state")?.dataset.state === "approved", null, { timeout: 10000 });
    assert.ok(await page.isHidden("#work-button"));
    assert.ok(await page.isHidden("#work-button + .explain"), "the (i) of the open spots stands alone beside the badge");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
