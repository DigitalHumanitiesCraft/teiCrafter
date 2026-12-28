// Proposals for the parts of a letter and the names in them, decided one after
// the other: a part is written as the menu writes it, inside its opener or
// closer and only where the schema allows it, the names inside it stay, and
// the walk takes the parts at the end from the back. Then the question before
// another file takes the place of open proposals, what is typed while the
// template of a new document loads, and the images of a corrected identifier.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { DEFAULT, SZD } from "../serve.mjs";
import { launch, LETTER_MANIFEST, openEditor, openLetter, startServer } from "./harness.mjs";
import { editorText, label, selectText, validate } from "./scenario.mjs";

const LETTER = await readFile(join(SZD, "data", "korrespondenzen", "o_szd.1207.tei.xml"), "utf8");
const POSTSCRIPT = await readFile(join(SZD, "data", "o_szd.1222.tei.xml"), "utf8");
const manifestOf = (/** @type {string} */ n) => `https://gams.uni-graz.at/o:szd.${n}/sdef:IIIF/getManifest`;

/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let plain;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  szd = await startServer();
  plain = await startServer(DEFAULT);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await szd?.close();
  await plain?.close();
});

/** Loads proposals as a file. @param {import("playwright").Page} page @param {any[]} proposals @param {string} [document] */
const load = (page, proposals, document = undefined) =>
  page.setInputFiles("#proposals-file", { name: "v.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ document, producer: { kind: "llm-agent", model: "test" }, proposals })) });

/** Waits for a status that fits. @param {import("playwright").Page} page @param {RegExp} pattern */
const says = (page, pattern) => page.waitForFunction((p) => new RegExp(p).test(document.getElementById("xml-status")?.textContent ?? ""), pattern.source, { timeout: 15000 });

/** Waits until the card shows a title. @param {import("playwright").Page} page @param {string} title */
const card = (page, title) =>
  page.waitForFunction((t) => !document.getElementById("proposal-card")?.hidden && document.getElementById("proposal-card-title")?.textContent === t, title, { timeout: 15000 });

/** The texts of the last paragraphs of the body. @param {string} text @param {number} count */
const lastParagraphs = (text, count) => [...text.slice(text.indexOf("<body>")).matchAll(/<p>([\s\S]*?)<\/p>/g)].slice(-count).map((m) => m[1].trim());

const PARTS = [
  { id: "date", text: "11 Portland Place London, den 30.Juni 1934.", element: "dateline" },
  { id: "london", text: "London", element: "placeName", attributes: { ref: "http://d-nb.info/gnd/4074335-4" } },
  { id: "salute", text: "Liebe Frau Meingast!", element: "salute", within: "opener" },
  { id: "anna", text: "Meingast", context: { before: "Liebe Frau " }, element: "persName", attributes: { ref: "#SZDPER.1575" } },
  { id: "greeting", text: "Mit den besten Grüssen Ihr", element: "salute", within: "closer" },
  { id: "signed", text: "Stefan Zweig", element: "signed" },
];

test("TC-PRO-01 proposals give a letter its parts and names one Enter at a time, valid throughout, and one undo takes one of them back", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(LETTER, "utf8"), name: "o_szd.1207.tei.xml", expected: [manifestOf("1207")] });
  try {
    const { page } = app;
    await load(page, PARTS, "o_szd.1207");
    
    await says(page, /^6 Vorschläge geladen\. F8/);
    await page.keyboard.press("Control+Home");
    await selectText(page, "11 Portland", 0, 0);
    await page.keyboard.press("F8");
    // The names begin behind the part they stand in, so the walk goes from the part to its names.
    const seen = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForFunction((last) => !document.getElementById("proposal-card")?.hidden && document.getElementById("proposal-card-title")?.textContent !== last, seen.at(-1) ?? "", { timeout: 15000 });
      const title = await label(page, "#proposal-card-title");
      seen.push(title);
      // The dialog of an action cannot make a paragraph a part, so changing is offered for names alone.
      assert.equal(await page.isVisible("#proposal-change"), ["Ort", "Person"].includes(title), title);
      await page.keyboard.press("Enter");
    }
    await says(page, /Alle Vorschläge sind entschieden/);
    assert.deepEqual([...seen].sort(), ["Anrede", "Gruß", "Ort", "Ort und Datum", "Person", "Unterschrift"].sort());
    assert.ok(seen.indexOf("Unterschrift") < seen.indexOf("Gruß"), seen.join(", "));
    const text = await editorText(page);
    const resp = /resp="#[^"]+ #[^"]+"/.source;
    assert.match(text, new RegExp(`<opener><dateline ${resp}>\\s+<lb/>11 Portland Place\\s+<placeName [^>]+>London</placeName>, den 30.Juni 1934.\\s+</dateline>\\s+<salute ${resp}>\\s+<lb/>Liebe Frau <persName [^>]+>Meingast</persName>!\\s+</salute></opener>`));
    assert.match(text, new RegExp(`<closer><salute ${resp}>\\s+<lb/>Mit den besten Grüssen Ihr\\s+</salute>\\s+<signed ${resp}>\\s+<lb/>Stefan Zweig\\s+</signed></closer>`));
    const body = (/** @type {string} */ t) => t.slice(t.indexOf("<body>")).replace(/<[^>]*>/g, "");
    assert.equal(body(text), body(LETTER.replace(/\r\n/g, "\n")));
    assert.equal(await validate(page), "TEI-konform");
    await page.click(".cm-content");
    await page.keyboard.press("Control+z");
    const back = await editorText(page);
    assert.ok(back !== text && (back.match(/ resp="/g) ?? []).length === (text.match(/ resp="/g) ?? []).length - 1);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 an accepted proposal of an action that resolves a marker takes the marker away", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(POSTSCRIPT, "utf8"), expected: [LETTER_MANIFEST] });
  try {
    const { page } = app;
    await load(page, [{ id: "u", text: "gleichwertig[?]", element: "unclear" }]);
    await says(page, /^1 Vorschlag geladen/);
    await selectText(page, "gleichwertig", -1, 0);
    await page.keyboard.press("F8");
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.click("#proposal-accept");
    await says(page, /Alle Vorschläge sind entschieden/);
    assert.match(await editorText(page), /<unclear resp="[^"]+">gleichwertig<\/unclear>(?!\[)/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 a part the schema refuses is not written, and the refusal names the paragraph that still follows", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(POSTSCRIPT, "utf8"), expected: [LETTER_MANIFEST] });
  try {
    const { page } = app;
    const was = await editorText(page);
    await load(page, [{ id: "g", text: "Mit besten Grüssen Ihr", element: "salute" }]);
    await says(page, /^1 Vorschlag geladen/);
    await page.keyboard.press("F8");
    for (let i = 0; i < 12 && (await page.isHidden("#proposal-card")); i++) {
      await page.keyboard.press("Escape");
      await page.keyboard.press("F8");
      await page.waitForTimeout(150);
    }
    // Two entries write this element, and the file names no parent.
    await card(page, "Anrede / Gruß");
    await page.click("#proposal-accept");
    await says(page, /Nicht ausgezeichnet: Gruß darf hier nicht in <closer> stehen\. Danach steht noch der Absatz „Stefan/);
    assert.equal(await editorText(page), was);
    assert.equal(await page.locator(".cm-proposal").count() > 0, true, "the proposal stays open");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** Changes the text as an edit beside the acceptance. @param {import("playwright").Page} page @param {string} from @param {string} to */
const edit = (page, from, to) =>
  page.evaluate(
    async ([a, b]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.sliceDoc().indexOf(a);
      view.dispatch({ changes: { from: at, to: at + a.length, insert: b } });
    },
    [from, to],
  );

test("TC-PRO-01 F8 passes a part left undecided and comes to every proposal once", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(LETTER, "utf8"), name: "o_szd.1207.tei.xml", expected: [manifestOf("1207")] });
  try {
    const { page } = app;
    await load(page, PARTS);
    await says(page, /^6 Vorschläge geladen/);
    await selectText(page, "11 Portland", 0, 0);
    const shown = [];
    for (let i = 0; i < 40 && new Set(shown).size < 6; i++) {
      await page.keyboard.press("F8");
      await page.waitForTimeout(120);
      if (await page.isVisible("#proposal-card")) shown.push(await label(page, "#proposal-card-title"));
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(shown, ["Ort und Datum", "Ort", "Anrede", "Person", "Unterschrift", "Gruß"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 an edit while the schema is asked takes the acceptance back: nothing is written at the old place", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(LETTER, "utf8"), name: "o_szd.1207.tei.xml", expected: [manifestOf("1207")] });
  try {
    const { page } = app;
    // Without a parent both entries are tried one after the other.
    await load(page, [{ id: "s", text: "Mit den besten Grüssen Ihr", element: "salute" }]);
    await says(page, /^1 Vorschlag geladen/);
    await selectText(page, "Mit den besten", 0, 0);
    await page.keyboard.press("F8");
    await card(page, "Anrede / Gruß");
    await page.keyboard.press("Enter");
    await edit(page, "Liebe Frau", "Werte Frau");
    await edit(page, "Mit den besten", "Mit sehr guten");
    const was = await editorText(page);
    await says(page, /passt nicht mehr zum Text/);
    assert.equal(await editorText(page), was);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 a name the schema refuses at its place is not written", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, szd.origin, { expected: [manifestOf("1207")] });
  try {
    const { page } = app;
    const text = LETTER.replace(/\r\n/g, "\n").replace("Liebe Frau Meingast", "Liebe Frau <code>Meingast</code>");
    await page.setInputFiles("#tei-file", { name: "brief.xml", mimeType: "text/xml", buffer: Buffer.from(text) });
    await page.waitForFunction(() => /Meingast/.test(document.querySelector(".cm-content")?.textContent ?? ""));
    await load(page, [{ id: "n", text: "Meingast", context: { before: "Liebe Frau " }, element: "persName", attributes: { ref: "#SZDPER.1575" } }]);
    await says(page, /^1 Vorschlag geladen/);
    await selectText(page, "Liebe Frau", 0, 0);
    await page.keyboard.press("F8");
    await card(page, "Person");
    await page.click("#proposal-accept");
    await says(page, /TEI erlaubt <persName> an dieser Stelle nicht/);
    assert.equal(await editorText(page), text);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 a postscript is proposed like the other parts and taken before the closing in front of it", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, szd.origin, {
    bytes: Buffer.from(POSTSCRIPT, "utf8"),
    expected: [LETTER_MANIFEST],
    prepare: async (context) => {
      await context.route("**/edition/actions.json", async (route) => {
        const registry = await (await route.fetch()).json();
        registry.actions.push({ id: "postscript", label: "Nachschrift", key: "n", element: "p", replaces: ["p"], within: "postscript", views: ["xml", "text"], enabled: true });
        await route.fulfill({ json: registry });
      });
    },
  });
  try {
    const { page } = app;
    const paragraphs = lastParagraphs(POSTSCRIPT.replace(/\r\n/g, "\n"), 4);
    await load(page, [
      { id: "g", text: paragraphs[0], element: "salute", within: "closer" },
      { id: "s", text: paragraphs[1], element: "signed" },
      { id: "p1", text: paragraphs[2], element: "p", within: "postscript" },
      { id: "p2", text: paragraphs[3], element: "p", within: "postscript" },
    ]);
    await says(page, /^4 Vorschläge geladen/);
    await selectText(page, "Mit besten", 0, 0);
    await page.keyboard.press("F8");
    for (const title of ["Nachschrift", "Nachschrift", "Unterschrift", "Gruß"]) {
      await card(page, title);
      const was = await editorText(page);
      await page.keyboard.press("Enter");
      for (let i = 0; i < 200 && (await editorText(page)) === was; i++) await page.waitForTimeout(50);
    }
    await says(page, /Alle Vorschläge sind entschieden/);
    assert.match(await editorText(page), /<closer><salute[^>]*>[\s\S]*<signed[^>]*>[\s\S]*<\/closer>\s*<postscript><p [^>]*>[\s\S]*<\/p>\s*<p [^>]*>[\s\S]*<\/p><\/postscript>/);
    assert.equal(await validate(page), "TEI-konform");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 another proposal file asks before open proposals and an unsaved log go", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(LETTER, "utf8"), name: "o_szd.1207.tei.xml", expected: [manifestOf("1207")] });
  try {
    const { page } = app;
    await load(page, PARTS);
    await says(page, /^6 Vorschläge geladen/);
    await load(page, PARTS.slice(0, 2));
    await page.waitForSelector("#ask-dialog[open]");
    assert.match(await label(page, "#ask-text"), /6 Vorschläge sind noch offen/);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#ask-dialog[open]", { state: "detached" });
    const pending = () => page.evaluate(() => new Set([...document.querySelectorAll("[data-proposal]")].map((e) => e.getAttribute("data-proposal"))).size);
    assert.ok((await pending()) > 2, "the open proposals are gone without a yes");
    await load(page, PARTS.slice(2, 3));
    await page.locator("#ask-dialog button", { hasText: "Andere laden" }).click();
    await says(page, /^1 Vorschlag geladen/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-NFR-03 what is typed while the template of a new document loads is asked about", { timeout: 60000 }, async () => {
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise((resolve) => (release = () => resolve(undefined)));
  const app = await openEditor(browser, plain.origin, {
    expected: [],
    prepare: async (context) => {
      await context.route("**/core/templates/tei.xml", async (route) => {
        await held;
        await route.continue();
      });
    },
  });
  try {
    const { page } = app;
    const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>Alt</p></body></text></TEI>';
    const files = "#tei-file";
    await page.setInputFiles(files, { name: "alt.xml", mimeType: "text/xml", buffer: Buffer.from(doc) });
    await page.waitForFunction(() => /Alt/.test(document.querySelector(".cm-content")?.textContent ?? ""));
    await page.setInputFiles(files, { name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from("Neu") });
    await selectText(page, "Alt", 3, 0);
    await page.keyboard.type(" und mehr");
    release();
    await page.waitForSelector("#ask-dialog[open]");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#new-dialog"), false);
    assert.match(await editorText(page), /Alt und mehr/);
    assert.deepEqual(app.errors, []);
  } finally {
    release();
    await app.close();
  }
});

test("TC-FAC-01 a corrected identifier loads its own images, and an address the person entered stays", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, szd.origin, { bytes: Buffer.from(LETTER, "utf8"), name: "o_szd.1207.tei.xml", expected: [manifestOf("1207"), manifestOf("1208"), manifestOf("1209")] });
  try {
    const { page } = app;
    const address = (/** @type {string} */ n) => page.waitForFunction((m) => /** @type {HTMLInputElement} */ (document.getElementById("iiif-url")).value === m, manifestOf(n), { timeout: 15000 });
    await address("1207");
    const correct = async (/** @type {string} */ from, /** @type {string} */ to) => {
      await selectText(page, `<idno type="objectId">o_szd.${from}`, `<idno type="objectId">o_szd.`.length, 4);
      await page.keyboard.type(to);
    };
    await correct("1207", "1208");
    await address("1208");
    if (await page.isHidden("#iiif-url")) await page.click("#source-toggle");
    await page.fill("#iiif-url", "https://example.org/own.json");
    await correct("1208", "1209");
    await page.waitForTimeout(2500);
    assert.equal(await page.inputValue("#iiif-url"), "https://example.org/own.json");
  } finally {
    await app.close();
  }
});

test("TC-FAC-02 a facsimile added to the open document shows without opening it again", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, plain.origin, { expected: [] });
  try {
    const { page } = app;
    const doc = '<TEI xmlns="http://www.tei-c.org/ns/1.0">\n<teiHeader><fileDesc><titleStmt><title>T</title></titleStmt><publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader>\n<text><body><pb facs="#s1" n="1"/><p>Alt</p></body></text></TEI>';
    await page.setInputFiles("#tei-file", { name: "alt.xml", mimeType: "text/xml", buffer: Buffer.from(doc) });
    await page.waitForFunction(() => /Alt/.test(document.querySelector(".cm-content")?.textContent ?? ""));
    await page.waitForTimeout(1500);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      view.dispatch({ changes: { from: view.state.sliceDoc().indexOf("<text>"), insert: '<facsimile><surface xml:id="s1"><graphic url="seite-1.jpg"/></surface></facsimile>\n' } });
    });
    await page.waitForFunction(() => /Bildordner öffnen/.test(document.getElementById("iiif-status")?.textContent ?? ""), null, { timeout: 15000 });
  } finally {
    await app.close();
  }
});

/** Opens the letter with open signs, loads proposals and goes to the first. @param {any[]} proposals @param {string} first @param {any} [more] */
async function walkFrom(proposals, first, more = {}) {
  const app = await openLetter(browser, szd.origin, { expected: [LETTER_MANIFEST], ...more });
  const { page } = app;
  await page.waitForFunction(() => /^\d/.test(document.getElementById("work-label")?.textContent ?? ""));
  await load(page, proposals);
  await says(page, /geladen/);
  await selectText(page, first, 0, 0);
  await page.keyboard.press("F8");
  await page.waitForSelector("#proposal-card:not([hidden])");
  return app;
}
// The first check of a session takes seconds, which is the time the next tests act in.
const REICHNER = { id: "r", text: "Reichner", element: "persName", attributes: { ref: "#SZDPER.2188" } };
const focused = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => document.activeElement?.id || (document.activeElement?.closest(".cm-editor") ? "editor" : document.activeElement?.tagName));
/** @param {import("playwright").Page} page */
async function logged(page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => document.getElementById("proposals-log")?.click())]);
  return JSON.parse(await readFile(await file.path(), "utf8")).decisions.map((/** @type {any} */ d) => `${d.id} ${d.decision}`);
}

test("TC-PRO-01 a key pressed before the next card stands reaches neither the text nor a proposal", { timeout: 60000 }, async () => {
  let free = () => {};
  const held = new Promise((resolve) => (free = () => resolve(undefined)));
  const prepare = (/** @type {import("playwright").BrowserContext} */ c) => c.route("**/register/szd-persons.json", async (route) => { await held; await route.continue().catch(() => {}); });
  const app = await walkFrom([{ id: "u", text: "Stefan[?]", element: "unclear" }, { id: "n", text: "Meingast", element: "persName", attributes: { ref: "#SZDPER.1575" } }], "Stefan[?]", { prepare });
  try {
    const { page } = app;
    const before = await editorText(page);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Delete");
    await page.waitForTimeout(300);
    assert.equal(await editorText(page), before);
    assert.doesNotMatch(await label(page, "#xml-status"), /entfallen/);
    free();
    await card(page, "Person");
    assert.equal(await editorText(page), before);
    assert.deepEqual(await logged(page), ["u rejected"]);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 Escape while the schema is asked takes the acceptance back, and the proposal stays open", { timeout: 60000 }, async () => {
  const app = await walkFrom([REICHNER, { id: "z", text: "Nizza", element: "placeName" }], "Reichner");
  try {
    const { page } = app;
    const before = await editorText(page);
    await page.keyboard.press("Enter");
    await says(page, /^Prüfe/);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !/^Prüfe/.test(document.getElementById("xml-status")?.textContent ?? ""), null, { timeout: 30000 });
    await page.waitForTimeout(300);
    assert.equal(await editorText(page), before);
    assert.equal(await page.isVisible("#proposal-card"), false);
    assert.equal(await focused(page), "editor");
    assert.equal(await page.locator('[data-proposal="r"]').count() > 0, true, "the proposal is gone");
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 an acceptance after one taken back waits for the schema and is not lost", { timeout: 60000 }, async () => {
  const app = await walkFrom([REICHNER], "Reichner");
  try {
    const { page } = app;
    await page.keyboard.press("Enter");
    await says(page, /^Prüfe/);
    await page.keyboard.press("Escape");
    await page.click('[data-proposal="r"]');
    await page.waitForSelector("#proposal-card:not([hidden])");
    await page.focus("#proposal-accept");
    await page.keyboard.press("Enter");
    for (let i = 0; i < 300 && !(await editorText(page)).includes(">Reichner</persName>"); i++) await page.waitForTimeout(100);
    assert.equal((await editorText(page)).split(">Reichner</persName>").length, 2);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 going on with F8 while the schema is asked keeps the card gone to", { timeout: 60000 }, async () => {
  const app = await walkFrom([REICHNER, { id: "h", text: "hat", context: { before: "Reichner " }, element: "orgName" }], "Reichner");
  try {
    const { page } = app;
    await page.keyboard.press("Enter");
    await says(page, /^Prüfe/);
    await page.keyboard.press("F8");
    await card(page, "Organisation");
    for (let i = 0; i < 200 && !(await editorText(page)).includes(">Reichner</persName>"); i++) await page.waitForTimeout(100);
    assert.match(await editorText(page), />Reichner<\/persName>/);
    await page.waitForTimeout(200);
    assert.equal(await label(page, "#proposal-card-title"), "Organisation");
    assert.equal(await page.isVisible("#proposal-card"), true);
    assert.equal(await focused(page), "proposal-accept");
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 a proposal an edit withdraws while the schema is asked stands in the log, and the caret goes back to the text", { timeout: 60000 }, async () => {
  const app = await walkFrom([REICHNER], "Reichner");
  try {
    const { page } = app;
    await page.keyboard.press("Enter");
    await says(page, /^Prüfe/);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.sliceDoc().indexOf("Reichner");
      view.dispatch({ changes: { from: at, to: at + 8, insert: "Reichmer" } });
    });
    await says(page, /passt nicht mehr/);
    assert.deepEqual(await logged(page), ["r edited"]);
    assert.equal(await focused(page), "editor");
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 F8 from a proposal to a sign closes its card", { timeout: 60000 }, async () => {
  const app = await walkFrom([REICHNER], "Reichner");
  try {
    await app.page.keyboard.press("F8");
    await app.page.waitForSelector("#actions:not([hidden])");
    assert.equal(await app.page.isVisible("#proposal-card"), false);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 a part without a named parent takes the likely one where the schema gives no answer, and the question names it", { timeout: 60000 }, async () => {
  const app = await walkFrom([{ id: "g", text: "Mit besten Grüssen Ihr", element: "salute" }], "Mit besten", { limits: { validation: 1 } });
  try {
    const { page } = app;
    await page.keyboard.press("Enter");
    await page.waitForSelector("#ask-dialog[open]");
    assert.match(await label(page, "#ask-dialog"), /„Gruß“ stünde dann in <closer>/);
    await page.locator("#ask-actions button[value=write]").click();
    for (let i = 0; i < 50 && !(await editorText(page)).includes("<closer>"); i++) await page.waitForTimeout(50);
    assert.match(await editorText(page), /<closer><salute [^>]*>\s*<lb\/>Mit besten Grüssen Ihr/);
  } finally {
    await app.close();
  }
});

test("TC-PRO-01 F8 pressed at once after a click in the text opens the card alone, and the walk goes on after the acceptance", { timeout: 90000 }, async () => {
  const app = await walkFrom([REICHNER, { id: "z", text: "Nizza", element: "placeName" }], "Nizza");
  try {
    const { page } = app;
    await page.keyboard.press("Escape");
    await selectText(page, "Reichner", 0, 0);
    // The key arrives before the timer that follows the released pointer, as it does on a busy machine; here that timer is slowed.
    await page.evaluate(() => {
      const text = /** @type {HTMLElement} */ (document.querySelector("#editor .cm-content"));
      const timer = window.setTimeout;
      window.setTimeout = /** @type {any} */ ((/** @type {() => void} */ run) => timer(run, 600));
      text.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      window.setTimeout = timer;
      text.dispatchEvent(new KeyboardEvent("keydown", { key: "F8", bubbles: true, cancelable: true }));
    });
    await card(page, "Person");
    await page.waitForTimeout(900);
    assert.equal(await page.isVisible("#actions"), false, "the menu stands under the card");
    await page.keyboard.press("Enter");
    await card(page, "Ort");
  } finally {
    await app.close();
  }
});
