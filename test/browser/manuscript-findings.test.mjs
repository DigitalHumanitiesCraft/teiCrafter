// TC-VAL-08 and TC-SAV-08 in the page, on variants of the trial edition under
// test/editions/codex answered by routes: where the edition numbers the lines
// of the manuscript, a finding inside the text names page, column and line as
// the text view labels them and keeps the line of the file beside its
// message, one in the header or in a companion keeps its line of the file,
// and a click still goes to the place. An anchor whose comment is gone, as a
// save that stopped after the apparatus file leaves it, is a notice that does
// not stand against the acceptance.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { launch, openEditor, press, startServer, unfoldFindings } from "./harness.mjs";
import { validate } from "./scenario.mjs";

const CODEX = join(import.meta.dirname, "..", "editions", "codex");
const EDITION = await readFile(join(CODEX, "edition", "edition.js"), "utf8");
const LINES = 'textView: { columnBreak: "cb", lineNumbers: { restartAt: ["page", "column"] }, placeLabels: { page: "fol. {n}", column: "fol. {page} {column}" } }';
const NUMBERED = EDITION.replace("  openWork: {", `  ${LINES},\n  openWork: {`);

const RULES = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt1" defaultPhase="editing">
  <sch:ns prefix="tei" uri="http://www.tei-c.org/ns/1.0"/>
  <sch:phase id="editing"><sch:active pattern="names"/><sch:active pattern="notes"/></sch:phase>
  <sch:pattern id="names"><sch:rule context="tei:placeName"><sch:assert id="place-key" role="warning" test="@key">The place has no key.</sch:assert></sch:rule></sch:pattern>
  <sch:pattern id="notes"><sch:rule context="tei:note"><sch:assert id="note-text" role="warning" test="normalize-space(.)">The note is empty.</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;

const HEAD = (await readFile(join(CODEX, "data", "kodex-kommentar.xml"), "utf8")).replace(/<body>[\s\S]*$/, "<body>");
const BOOK = `${HEAD}
      <pb n="1r"/>
      <cb/>
      <p>
        <lb/>Hier hebt die <anchor xml:id="start_1"></anchor>erste<anchor xml:id="end_1"></anchor> Zeile an
        <lb/>und <placeName>Prag</placeName> steht in der zweiten
        <cb/>
        <lb/>bis zur <anchor xml:id="start_2"></anchor>neuen<anchor xml:id="end_2"></anchor> Spalte<anchor xml:id="point_1"></anchor>.
      </p>
    </body>
  </text>
  <xi:include href="kodex-kommentar.app.xml"/>
</TEI>
`;
const APP = `<?xml version="1.0" encoding="UTF-8"?>
<standOff xmlns="http://www.tei-c.org/ns/1.0">
    <listApp>
      <app from="#start_1" to="#end_1" type="textual">
        <note xml:lang="de">Der Anfang.</note>
        <note xml:lang="en"></note>
      </app>
    </listApp>
</standOff>
`;
/** The line of the file on which a text stands. @param {string} text @param {string} words */
const lineOf = (text, words) => text.slice(0, text.indexOf(words)).split("\n").length;

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
before(async () => {
  browser = await launch();
  server = await startServer(CODEX);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens the book with its apparatus from the served data. @param {{ edition?: string, book?: string, rules?: string }} [options] */
async function open({ edition = NUMBERED, book = BOOK, rules = RULES } = {}) {
  const body = (/** @type {string} */ contentType, /** @type {string} */ text) => (/** @type {import("playwright").Route} */ route) => route.fulfill({ status: 200, contentType, body: text });
  const app = await openEditor(browser, server.origin, {
    path: "/?doc=data/kodex-kommentar.xml",
    expected: [],
    prepare: async (context) => {
      await context.route(`${server.origin}/edition/edition.js`, body("text/javascript", edition));
      await context.route(`${server.origin}/edition/rules.sch`, body("application/xml", rules));
      await context.route(`${server.origin}/data/kodex-kommentar.xml`, body("application/xml", book));
      await context.route(`${server.origin}/data/kodex-kommentar.app.xml`, body("application/xml", APP));
    },
  });
  await app.page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt" && !document.getElementById("file-button")?.hidden, null, { timeout: 15000 });
  return app;
}

/** The findings of the status area: the words of the button that leads to the place, and the whole entry. @param {import("playwright").Page} page */
const findings = (page) => page.$$eval("#xml-status li", (els) => els.map((el) => ({ place: el.querySelector("button")?.textContent ?? "", text: el.textContent ?? "" })));
/** Waits until a finding that matches stands in the status area with a place that matches. @param {import("playwright").Page} page @param {RegExp} message @param {RegExp} place */
const waitFor = (page, message, place) =>
  page.waitForFunction(
    ([m, p]) => [...document.querySelectorAll("#xml-status li")].some((el) => new RegExp(m).test(el.textContent ?? "") && new RegExp(p).test(el.querySelector("button")?.textContent ?? "")),
    [message.source, place.source],
    { timeout: 15000 },
  );
/** The text of the line of the file the caret stands on. @param {import("playwright").Page} page */
const caretLine = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
    return view.state.doc.lineAt(view.state.selection.main.head).number;
  });

test("TC-SAV-08 anchors whose comment is gone are a notice with their place in the manuscript, which a click reaches and which leaves the acceptance open", { timeout: 60000 }, async () => {
  const app = await open();
  const { page } = app;
  try {
    await waitFor(page, /start_2/, /^fol\. 1r b, Z\. 1$/);
    const shown = await findings(page);
    assert.deepEqual(shown.map((f) => f.place), ["fol. 1r b, Z. 1", "fol. 1r b, Z. 1"]);
    assert.match(shown[0].text, new RegExp(`Hinweis, Kommentare: .*start_2.*\\(XML-Zeile ${lineOf(BOOK, "start_2")}\\)$`));
    assert.match(shown[1].text, /end_2/);
    assert.ok(!shown.some((f) => /start_1|end_1|point_1/.test(f.text)));
    assert.notEqual(await page.getAttribute("#xml-status", "data-state"), "error");
    await unfoldFindings(page);
    await page.locator("#xml-status li button").first().click();
    assert.equal(await caretLine(page), lineOf(BOOK, "start_2"));

    // Valid, and with the notice still shown the document can be accepted.
    assert.equal(await validate(page), "TEI-konform");
    await waitFor(page, /start_2/, /^fol\. 1r b, Z\. 1$/);
    await page.waitForFunction(() => !document.getElementById("accept")?.hidden, null, { timeout: 10000 });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-05 findings a book brings with it stand folded behind their number, stay as the person leaves them through an edit, and a new finding shows at once", { timeout: 60000 }, async () => {
  const app = await open();
  const { page } = app;
  const old = page.locator('#xml-status details[data-findings="inherited"]');
  const unfolded = () => old.evaluate((d) => /** @type {HTMLDetailsElement} */ (d).open);
  /** Replaces words of the book in the editor and waits for the check that follows. @param {string} words @param {string} by */
  const edit = async (words, by) => {
    await page.evaluate(
      async ({ words, by }) => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
        const from = view.state.sliceDoc().indexOf(words);
        view.dispatch({ changes: { from, to: from + words.length, insert: by }, userEvent: "input.type" });
      },
      { words, by },
    );
    await page.waitForTimeout(1200);
  };
  try {
    await old.waitFor({ timeout: 15000 });
    assert.equal(await unfolded(), false);
    assert.equal(await old.locator("summary").innerText(), "2 bekannte Befunde");
    await edit("Zeile an", "Zeile hier an");
    assert.equal(await unfolded(), false, "an edit unfolds the findings");
    await unfoldFindings(page);
    await edit("Zeile hier an", "Zeile an");
    assert.equal(await unfolded(), true, "an edit folds what the person opened");
    await old.locator("summary").click();
    // The comment on the first line loses its place, which is new and stands open beside the folded ones.
    await edit('<anchor xml:id="start_1"></anchor>', "");
    const fresh = await page.evaluate(() => [...document.querySelectorAll("#xml-status li")].filter((li) => li.checkVisibility()).map((li) => li.textContent));
    assert.ok(fresh.length >= 1 && fresh.some((f) => /start_1/.test(f ?? "")), JSON.stringify(fresh));
    assert.equal(await unfolded(), false, "the new finding unfolds the old ones");
    assert.equal(await old.locator("summary").innerText(), "2 bekannte Befunde");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-08 a finding of the project rules names its place in the manuscript, one in the apparatus its file and line, in the status and in the dialog", { timeout: 60000 }, async () => {
  const app = await open();
  const { page } = app;
  try {
    await validate(page);
    await waitFor(page, /place-key/, /^fol\. 1r a, Z\. 2$/);
    const note = (await findings(page)).find((f) => /The note is empty/.test(f.text));
    assert.equal(note?.place, "");
    assert.match(note?.text ?? "", new RegExp(`kodex-kommentar\\.app\\.xml, Zeile ${lineOf(APP, "</note>\n      </app>")}`));

    await press(page, "#rules-button");
    await page.waitForSelector("#rules-results li", { timeout: 15000 });
    const row = page.locator("#rules-results li", { hasText: "place-key" });
    assert.equal(await row.locator("button").textContent(), "fol. 1r a, Z. 2");
    assert.match((await row.textContent()) ?? "", new RegExp(`\\(XML-Zeile ${lineOf(BOOK, "Prag")}\\)$`));
    await row.locator("button").click();
    assert.equal(await caretLine(page), lineOf(BOOK, "Prag"));

    // The number in the text view is the one the finding names.
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview-numbered .tv-line");
    assert.equal(await page.locator(".cm-line", { hasText: "steht in der zweiten" }).locator(".tv-line").textContent(), "2");

    // An edit that adds a manuscript line before the finding moves the place of the notice with it.
    await page.click("#view-xml");
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const at = view.state.doc.toString().indexOf("<lb/>bis zur");
      view.dispatch({ changes: { from: at, insert: "<lb/>Eine Zeile mehr\n        " } });
    });
    await waitFor(page, /start_2/, /^fol\. 1r b, Z\. 2$/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-08 an edition makes anchors without an entry stand against the acceptance by a rule of its own", { timeout: 60000 }, async () => {
  const rule = `<sch:pattern id="names"><sch:rule context="tei:anchor[starts-with(@xml:id, 'start_')]"><sch:assert id="entry" role="error" test="concat('#', @xml:id) = //tei:app/@from">The anchor has no entry.</sch:assert></sch:rule></sch:pattern>`;
  const app = await open({ rules: RULES.replace(/<sch:pattern id="names">.*<\/sch:pattern>/, rule) });
  const { page } = app;
  try {
    assert.notEqual(await validate(page), "TEI-konform");
    await waitFor(page, /The anchor has no entry/, /^fol\. 1r b, Z\. 1$/);
    assert.equal((await findings(page)).filter((f) => /The anchor has no entry/.test(f.text)).length, 1);
    assert.equal(await page.getAttribute("#xml-status", "data-state"), "error");
  } finally {
    await app.close();
  }
});

test("TC-VAL-08 a schema error in the text names the manuscript line and one in the header the line of the file", { timeout: 60000 }, async () => {
  const book = BOOK.replace("<lb/>und <placeName>", '<lb/>und <hi unbekannt="1">der</hi> <placeName>').replace("<titleStmt>", '<titleStmt unbekannt="1">');
  const app = await open({ book });
  const { page } = app;
  try {
    await validate(page);
    await waitFor(page, /unbekannt|hi/, /^fol\. 1r a, Z\. 2$/);
    const places = (await findings(page)).map((f) => f.place);
    assert.ok(places.includes(`Zeile ${lineOf(book, "<titleStmt")}`), JSON.stringify(places));
  } finally {
    await app.close();
  }
});

test("TC-VAL-08 an edition that numbers no manuscript lines names the line of the file, as before", { timeout: 60000 }, async () => {
  const app = await open({ edition: EDITION });
  const { page } = app;
  try {
    await validate(page);
    await waitFor(page, /place-key/, /^Zeile \d+$/);
    const shown = await findings(page);
    assert.equal(shown.find((f) => /place-key/.test(f.text))?.place, `Zeile ${lineOf(BOOK, "Prag")}`);
    assert.ok(shown.every((f) => !/XML-Zeile|fol\./.test(f.text)));
    assert.equal(shown.find((f) => /start_2/.test(f.text))?.place, `Zeile ${lineOf(BOOK, "start_2")}`);
  } finally {
    await app.close();
  }
});
