// The project rules of an edition (TC-VAL-02, TC-VAL-03, TC-VAL-04, TC-EDN-02): the SZD
// test edition names a Schematron (edition/rules.sch) whose phase editing runs
// after every valid result and blocks the acceptance with its errors, and
// whose phases review and editing a person runs in a dialog. A finding names
// rule, message and line and goes there. The rules run in a worker within
// their time limit, and the default edition, which names no rules, shows
// neither the dialog nor a word of them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { docState, launch, offered, openEditor, openLetter, press, startServer, status, unfoldFindings } from "./harness.mjs";
import { validate } from "./scenario.mjs";
import { DEFAULT, SZD } from "../serve.mjs";

const REICHNER = readFileSync(join(SZD, "data", "korrespondenzen", "o_szd.1750.tei.xml"));
const REICHNER_OPEN = { bytes: REICHNER, name: "o_szd.1750.tei.xml", expected: ["https://gams.uni-graz.at/o:szd.1750/sdef:IIIF/getManifest"] };

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let plain;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer();
  plain = await startServer(DEFAULT);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  await plain?.close();
});

/** Replaces the first occurrence of `from` in the editor by `to`. @param {import("playwright").Page} page @param {string} from @param {string} to */
const replace = (page, from, to) =>
  page.evaluate(
    async ([from, to]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf(from);
      view.dispatch({ changes: { from: at, to: at + from.length, insert: to } });
    },
    [from, to],
  );

/** The line of the caret. @param {import("playwright").Page} page */
const caretLine = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
    return view.state.doc.lineAt(view.state.selection.main.head).number;
  });

test("TC-VAL-03 the automatic phase runs after a valid result, and its error is a finding with rule and line that blocks the acceptance and goes to its place", async () => {
  const app = await openLetter(browser, server.origin, REICHNER_OPEN);
  try {
    const { page } = app;
    assert.equal(await validate(page), "TEI-konform");
    assert.match(await status(page), /Projektregeln: nichts gefunden\./);
    assert.deepEqual(await docState(page), ["Bereit zur Abnahme", ""]);

    // An edit after the valid result takes the acceptance away until the next check.
    await replace(page, '<pb n="2"', '<pb n="3"');
    await page.waitForFunction(() => document.getElementById("accept")?.hidden === true, null, { timeout: 10000 });
    const line = /** @type {string} */ (await app.text()).split("\n").findIndex((l) => l.includes('<pb n="3"')) + 1;
    assert.equal(await validate(page), "1 Regelfehler");
    assert.match(await status(page), new RegExp(`Zeile ${line} Regel pb-n: The page break should carry n="2", the number of its page in the document, and carries "3"\\.`));
    assert.equal(await page.getAttribute("#xml-status", "data-state"), "error");
    assert.deepEqual(await docState(page), ["In Bearbeitung", "die Projektregeln finden einen Fehler"]);
    assert.ok(await page.isHidden("#accept"), "the acceptance is not offered");
    assert.ok(await page.isEnabled("#tei-save"), "saving stays possible");

    await page.click(`#xml-status button:text-is("Zeile ${line}")`);
    assert.equal(await caretLine(page), line);

    // An acceptance asked for anyway writes nothing.
    const before = await app.text();
    await page.evaluate(() => document.getElementById("accept")?.click());
    await page.waitForFunction(() => /Nicht abgenommen/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 15000 });
    assert.equal(await app.text(), before);
    assert.doesNotMatch(/** @type {string} */ (await app.text()), /status="approved"/);

    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-09 a finding behind line 65,535 of a long document leads to its own line, for the project rules and for the schema", async () => {
  // Two wrong page breaks behind the limit, some lines apart.
  const text = REICHNER.toString("utf8").replace('<pb n="2"', `${"\n".repeat(66000)}<pb n="7"/>\n\n\n<pb n="8"`);
  const lineOf = (/** @type {string} */ part) => text.slice(0, text.indexOf(part)).split("\n").length;
  const app = await openLetter(browser, server.origin, { ...REICHNER_OPEN, bytes: Buffer.from(text) });
  try {
    const { page } = app;
    assert.equal(await validate(page), "2 Regelfehler");
    await unfoldFindings(page);
    for (const part of ['<pb n="8"', '<pb n="7"/>']) {
      const line = lineOf(part);
      assert.ok(line > 65535);
      await page.click(`#xml-status button:text-is("Zeile ${line.toLocaleString("de-DE")}")`);
      assert.equal(await caretLine(page), line);
    }

    await replace(page, '<pb n="7"/>', "<nope/>");
    await validate(page);
    await unfoldFindings(page);
    const line = lineOf('<pb n="7"/>');
    await page.click(`#xml-status button:text-is("Zeile ${line.toLocaleString("de-DE")}")`);
    assert.equal(await caretLine(page), line);
    assert.match(await status(page), /nope/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-03 a warning of the automatic phase stands in the status beside the valid sentence and neither reddens it nor blocks the acceptance", async () => {
  const app = await openLetter(browser, server.origin, REICHNER_OPEN);
  try {
    const { page } = app;
    const title = /** @type {string} */ (await app.text()).match(/<titleStmt>\s*<title>([^<]*)<\/title>/)?.[1] ?? "";
    await replace(page, `<title>${title}</title>`, "<title>Brief</title>");
    assert.equal(await validate(page), "TEI-konform");
    const shown = await status(page);
    assert.match(shown, /^Gültig gegen /);
    assert.match(shown, /Warnung, Regel short-title: The title "Brief" is shorter than eight characters/);
    assert.notEqual(await page.getAttribute("#xml-status", "data-state"), "error");
    assert.deepEqual(await docState(page), ["Bereit zur Abnahme", ""]);
  } finally {
    await app.close();
  }
});

test("TC-VAL-03 the button counts every place of a rule, also those a finding stands for beyond the first ones", async () => {
  const app = await openLetter(browser, server.origin, REICHNER_OPEN);
  try {
    const { page } = app;
    await replace(page, '<pb n="2"', `${'<pb n="0"/>'.repeat(60)}<pb n="2"`);
    assert.equal(await validate(page), "61 Regelfehler");
  } finally {
    await app.close();
  }
});

/**
 * A context step that serves the SZD edition with its slot projectRules changed.
 * @param {(edition: string) => string} change
 */
const editionWith = (change) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.route(`${server.origin}/edition/edition.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: change(await response.text()) });
  });
};

test("TC-VAL-03 an edition that does not let its rules decide the acceptance shows their error, says so and offers the acceptance", async () => {
  const prepare = editionWith((text) => text.replace('automatic: { phase: "editing", label: "Bearbeitung" },', 'automatic: { phase: "editing", label: "Bearbeitung" }, blocksAcceptance: false,'));
  const app = await openLetter(browser, server.origin, { ...REICHNER_OPEN, prepare });
  try {
    const { page } = app;
    await replace(page, '<pb n="2"', '<pb n="3"');
    assert.equal(await validate(page), "1 Regelfehler");
    const shown = await status(page);
    assert.match(shown, /^Gültig gegen .*Projektregeln finden etwas, das diese Edition für die Abnahme nicht verlangt\./);
    assert.match(shown, /Regel pb-n/);
    assert.deepEqual(await docState(page), ["Bereit zur Abnahme", ""]);
    await page.click("#accept");
    await page.waitForFunction(() => /^Abgenommen und/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 60000 });
    assert.match(await status(page), /^Abgenommen und gültig gegen .*Projektregeln finden etwas, das diese Edition für die Abnahme nicht verlangt\./);
  } finally {
    await app.close();
  }
});

test("TC-EDN-02 a phase the slot names that the rules lack stops the start as a problem of the edition", async () => {
  const prepare = editionWith((text) => text.replace('automatic: { phase: "editing"', 'automatic: { phase: "editng"'));
  const app = await openEditor(browser, server.origin, { expected: [], prepare });
  try {
    await app.page.waitForSelector(".edition-problems");
    assert.match(await app.page.locator(".edition-problems").innerText(), /projectRules\.automatic\.phase nennt die Phase editng, die die Projektregeln nicht haben\. Die Projektregeln haben die Phasen editing und review\./);
  } finally {
    await app.close();
  }
});

test("TC-VAL-02 a phase on request runs in the dialog of the project rules, names its findings by severity, rule and line, and a finding goes to its line", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    assert.equal((await page.locator("#rules-button").textContent())?.trim(), "Projektregeln");
    await press(page, "#rules-button");
    await page.waitForSelector("#rules-dialog[open]");
    assert.deepEqual(await page.locator("#rules-phase option").allTextContents(), ["Durchsicht", "Bearbeitung"]);
    await page.waitForFunction(() => /Warnung/.test(document.getElementById("rules-summary")?.textContent ?? ""), null, { timeout: 30000 });
    assert.match(await page.locator("#rules-summary").innerText(), /^Durchsicht: 0 Fehler und \d+ Warnungen?\.$/);
    const first = page.locator("#rules-results li").first();
    assert.match(await first.innerText(), /^Warnung uncertain-reading Zeile \d+ The paragraph holds a reading marked as uncertain/);
    const line = Number((await first.locator("button").innerText()).replace(/\D/g, ""));
    await first.locator("button").click();
    assert.ok(await page.isHidden("#rules-dialog"), "the dialog closes");
    assert.equal(await caretLine(page), line);

    await press(page, "#rules-button");
    await page.selectOption("#rules-phase", "editing");
    await page.waitForFunction(() => /Bearbeitung:/.test(document.getElementById("rules-summary")?.textContent ?? ""), null, { timeout: 30000 });
    assert.equal(await page.locator("#rules-summary").innerText(), "Bearbeitung: Die Regeln dieser Phase finden nichts.");
    assert.equal(await page.locator("#rules-results li").count(), 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-04 project rules that exceed their time limit are not checked and block the acceptance, and the next check runs them again", async () => {
  // The start of the editor reads the rules first; the second request, the worker's, never gets an answer.
  let requests = 0;
  const prepare = async (/** @type {import("playwright").BrowserContext} */ context) => {
    await context.route(`${server.origin}/edition/rules.sch`, (route) => (++requests === 2 ? undefined : route.continue()));
  };
  const app = await openLetter(browser, server.origin, { ...REICHNER_OPEN, limits: { rules: 3000 }, prepare });
  try {
    const { page } = app;
    assert.equal(await validate(page), "Nicht geprüft");
    assert.match(await status(page), /Projektregeln nicht geprüft: Die Phase Bearbeitung von Projektregeln hat nicht innerhalb von 3 s geantwortet/);
    assert.deepEqual(await docState(page), ["In Bearbeitung", "Projektregeln nicht geprüft"]);
    assert.ok(await page.isHidden("#accept"));
    assert.equal(await validate(page), "TEI-konform");
    assert.deepEqual(await docState(page), ["Bereit zur Abnahme", ""]);
  } finally {
    await app.close();
  }
});

const POEM = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>A poem</title></titleStmt>
      <publicationStmt><p>Test file</p></publicationStmt>
      <sourceDesc><p>Written for this check</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <lg>
        <l>First line</l>
        <l>Second line</l>
      </lg>
    </body>
  </text>
</TEI>
`;

test("an edition without project rules shows no dialog for them and validates without a word of them", async () => {
  const served = async (/** @type {import("playwright").BrowserContext} */ context) => {
    await context.route(`${plain.origin}/data/poem.xml`, (route) => route.fulfill({ status: 200, contentType: "application/xml", body: POEM }));
  };
  const app = await openEditor(browser, plain.origin, { path: "/?doc=data/poem.xml", expected: [], prepare: served });
  try {
    const { page } = app;
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("poem.xml"), null, { timeout: 15000 });
    assert.ok(!(await offered(page, "#rules-button")));
    assert.equal(await validate(page), "TEI-konform");
    assert.doesNotMatch(await status(page), /Projektregeln/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
