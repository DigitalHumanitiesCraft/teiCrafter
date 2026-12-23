// Signs and texts no key has (insertions): the palette by key and pointer, a
// typed sign written in its element, the choice of a sign with several
// meanings, new words, two exchanged words and the number of a Roman numeral
// proposed in the dialog. The edition is the trial edition test/editions/words
// with these slots added on the way to the browser, and the text is made up
// for the cases.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer } from "./harness.mjs";
import { caretAt, editorText, selectText } from "./scenario.mjs";

const EDITION = new URL("../editions/words/", import.meta.url);
const SOURCE = await readFile(new URL("edition/edition.js", EDITION), "utf8");
const SLOTS = `
export default {
  ...base,
  writtenForm: { attributeOrder: "alphabetical", block: true },
  insertions: {
    groups: [
      { label: "Buchstaben", signs: [{ sign: "ſ", label: "langes s" }, { sign: "\\u0304", label: "Strich darüber" }] },
      { label: "Ergänzte Zeichen", form: "supplied", signs: [{ sign: ",", label: "Komma", typed: true }, { sign: "-", label: "Strich" }] },
      { label: "Zeichen der Quelle", form: "mark", signs: [{ sign: "•", label: "Punkt auf der Zeile", typed: true }, { sign: "-", label: "Trennstrich", form: "hyphen" }] },
    ],
    forms: {
      supplied: { label: "ergänztes Satzzeichen", place: "beside", elements: [{ element: "supplied", attributes: { reason: "punctuation" } }, { element: "pc" }] },
      mark: { label: "Zeichen der Quelle", place: "beside", elements: [{ element: "pc" }] },
      hyphen: { label: "Trennstrich im Wort", place: "inside", elements: [{ element: "pc" }] },
      word: { label: "Ergänztes Wort", place: "beside", text: true, elements: [{ element: "supplied" }, { element: "w", id: true, attributes: { lemma: "{text}" } }] },
      addition: { label: "Zusatz", place: "beside", text: true, elements: [{ element: "add", ask: [{ name: "place", label: "Stelle", values: [{ value: "margin", label: "am Rand" }] }] }, { element: "w" }] },
    },
    exchange: { from: { element: "surplus", attributes: { reason: "exchanged" } }, to: { element: "supplied", attributes: { reason: "exchanged" } } },
  },
};
`;
const ACTIONS = {
  actions: [
    { id: "number", label: "Nummer", key: "n", element: "num", attributes: [{ name: "value", label: "Zahl", ask: true, roman: { letters: { U: "V" }, skip: ["CAP"] } }], views: ["xml", "text"], enabled: true },
  ],
};
const TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Probe</title></titleStmt>
      <publicationStmt><p>Probe</p></publicationStmt>
      <sourceDesc><p>Probe</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <p>
        <lb n="1"/>
        <w xml:id="w1" lemma="cap">CAP</w>
        <w xml:id="w2">XUI</w>
        <w xml:id="w3" lemma="haus">haus</w>
        <w xml:id="w4" lemma="garten">garten</w>
      </p>
    </body>
  </text>
</TEI>
`;
const behind = (/** @type {string} */ word, /** @type {string} */ added) => TEXT.replace(`${word}</w>\n`, `${word}</w>\n${added}`);
const COMMA = '        <supplied reason="punctuation">\n          <pc>,</pc>\n        </supplied>\n';

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer(fileURLToPath(EDITION));
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens the text in the text view and runs a case. @param {(page: import("playwright").Page) => Promise<void>} body @param {object} [device] @param {{ text?: string, more?: string }} [other] another text, and slots beside those of the case */
async function scene(body, device = {}, { text = TEXT, more = "" } = {}) {
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(text, "utf8"),
    name: "signs.tei.xml",
    expected: [],
    device,
    async prepare(context) {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: SOURCE.replace("export default {", "const base = {") + SLOTS.replace("...base,", (line) => `${line}${more}`) }));
      await context.route("**/edition/actions.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(ACTIONS) }));
    },
  });
  try {
    await app.page.click("#view-text");
    await app.page.waitForSelector(".cm-textview");
    await body(app.page);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
}
/** @param {import("playwright").Page} page */
const said = (page) => page.textContent("#xml-status");
const inPalette = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => (document.activeElement?.closest("#palette") ? (document.activeElement.textContent ?? "") : null));

test("TC-EDT-22 a typed comma stands in its element, the status says so, one undo and one Backspace take it back", () =>
  scene(async (page) => {
    await caretAt(page, "haus</w>", 4);
    await page.keyboard.type(",");
    assert.equal(await editorText(page), behind("haus", COMMA));
    assert.match((await said(page)) ?? "", /„,“ eingefügt als: ergänztes Satzzeichen/);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.type(",•");
    assert.equal(await editorText(page), behind("haus", `${COMMA}        <pc>•</pc>\n`));
    await page.keyboard.press("Backspace");
    // What was said of the sign goes with it.
    assert.doesNotMatch((await said(page)) ?? "", /eingefügt/);
    await page.keyboard.press("Backspace");
    assert.equal(await editorText(page), TEXT);
  }));

test("TC-EDT-22 the palette opens by its key at the caret, is walked by the arrow keys, writes a letter as typed and puts it first the next time", () =>
  scene(async (page) => {
    await caretAt(page, "haus</w>", 4);
    await page.keyboard.press("Control+,");
    assert.match((await inPalette(page)) ?? "", /ſlanges s/);
    // Every sign has its name, and those that do not stand here are switched off.
    assert.deepEqual(await page.locator("#palette button:disabled").allTextContents(), []);
    await page.keyboard.press("ArrowRight");
    assert.match((await inPalette(page)) ?? "", /◌\u0304Strich darüber/);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    assert.equal(await editorText(page), TEXT.replace('lemma="haus">haus', 'lemma="hausſ">hausſ'));
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-content")), true);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.press("Control+,");
    assert.deepEqual(await page.locator("#palette h3").allTextContents(), ["Zuletzt benutzt", "Buchstaben", "Ergänzte Zeichen", "Zeichen der Quelle", "Neuer Text"]);
    // Escape leaves the text and the caret as they were.
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#palette").isVisible(), false);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".cm-content")), true);
    assert.equal(await editorText(page), TEXT);
  }));

test("TC-EDT-22 the button opens and closes the palette by pointer, a form of another place is switched off, and the XML view offers plain signs alone", () =>
  scene(async (page) => {
    await caretAt(page, "haus</w>", 2);
    await page.click("#palette-button");
    assert.deepEqual(await page.locator("#palette button:disabled").allTextContents(), [",Komma", "-Strich", "•Punkt auf der Zeile"]);
    await page.click("#palette-button");
    assert.equal(await page.locator("#palette").isVisible(), false);
    await page.click("#palette-button");
    await page.locator("#palette button", { hasText: "Trennstrich" }).click();
    assert.equal(await editorText(page), TEXT.replace(">haus<", ">ha<pc>-</pc>us<"));
    await page.keyboard.press("Control+z");
    await page.click("#view-xml");
    await page.click("#palette-button");
    assert.deepEqual(await page.locator("#palette h3").allTextContents(), ["Buchstaben"]);
  }));

test("TC-EDT-22 a typed sign with several meanings asks which, and nothing is written before the answer", () =>
  scene(async (page) => {
    await caretAt(page, "haus</w>", 4);
    await page.keyboard.type("-");
    await page.waitForSelector("#palette:popover-open");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(await page.locator("#palette button").allTextContents(), ["-ergänztes Satzzeichen", "-Trennstrich im Wort"]);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    assert.equal(await editorText(page), TEXT.replace("haus</w>", "haus<pc>-</pc>\n        </w>"));
    // One Backspace takes the sign and its element out of the word.
    await page.keyboard.press("Backspace");
    assert.equal(await editorText(page), TEXT);
  }));

test("TC-EDT-22 a new text is written with its elements and the value chosen", () =>
  scene(async (page) => {
    await caretAt(page, "haus</w>", 4);
    await page.keyboard.press("Control+,");
    await page.fill("#palette input", "und hof");
    await page.keyboard.press("Enter");
    const words = '        <supplied>\n          <w lemma="und" xml:id="w5">und</w>\n          <w lemma="hof" xml:id="w6">hof</w>\n        </supplied>\n';
    assert.equal(await editorText(page), behind("haus", words));
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.press("Control+,");
    await page.locator("#palette select").first().selectOption("addition");
    await page.locator('#palette select[name="0:place"]').selectOption("margin");
    await page.fill("#palette input", "hof");
    await page.keyboard.press("Enter");
    assert.equal(await editorText(page), behind("haus", '        <add place="margin">\n          <w>hof</w>\n        </add>\n'));
  }));

test("TC-EDT-23 the menu marks two selected words as exchanged and takes the pair back", () =>
  scene(async (page) => {
    await selectText(page, TEXT.slice(TEXT.indexOf('<w xml:id="w3"'), TEXT.indexOf("garten</w>") + 10));
    await page.keyboard.press("Control+.");
    await page.locator("#actions button", { hasText: "Als vertauscht markieren" }).click();
    const written = await editorText(page);
    assert.match(written, /<surplus reason="exchanged">\s*<w xml:id="w3" lemma="haus">haus<\/w>\s*<\/surplus>\s*<w xml:id="w4" lemma="garten">garten<\/w>\s*<supplied reason="exchanged">\s*<w lemma="haus">haus<\/w>\s*<\/supplied>/);
    await caretAt(page, '<w lemma="haus">haus', 17);
    await page.keyboard.press("Control+.");
    await page.locator("#actions button", { hasText: "Vertauschung zurücknehmen" }).click();
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), written);
  }));

test("TC-EDT-24 the dialog proposes the number of a Roman numeral with its source, and the person confirms or changes it", () =>
  scene(async (page) => {
    await selectText(page, TEXT.slice(TEXT.indexOf('<w xml:id="w1"'), TEXT.indexOf("XUI</w>") + 7));
    await page.keyboard.press("Control+.");
    await page.locator('#actions button[data-action="number"]').click();
    assert.equal(await page.inputValue("#mark-value"), "16");
    assert.match((await page.textContent("#mark-value-proposal")) ?? "", /„CAP XUI“ ist als 16 gelesen/);
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.querySelector("#mark-dialog")).open);
    assert.match(await editorText(page), /<num value="16">\s*<w xml:id="w1"/);
  }));

const LONG = TEXT.replace("      </p>\n", `${Array.from({ length: 60 }, (_, i) => `        <lb n="${i + 2}"/>\n        <w>zeile${i + 2}</w>\n`).join("")}      </p>\n`);

test("TC-EDT-22 where the passages are counted the button says where signs go", () =>
  scene(async (page) => {
    await page.click("#view-numbering");
    await page.click("#palette-button");
    assert.equal(await page.locator("#palette").isVisible(), false);
    assert.match((await said(page)) ?? "", /nur im Text und im XML/);
  }, {}, { more: 'numbering: { label: "Verse", within: { element: "div" }, levels: [{ element: "l", label: "Vers" }] },' }));

test("TC-EDT-22 the palette leaves the line it writes into in view, wherever the line stands in the window, and also when it says why it writes nothing", { timeout: 60000 }, async () => {
  for (const height of [768, 420]) {
    await scene(async (page) => {
      for (const word of ["haus", "zeile6", "zeile9", "zeile12", "zeile30", "zeile61"]) {
        await caretAt(page, `${word}</w>`, word.length);
        await page.keyboard.press("Control+,");
        const seen = () => page.evaluate(() => {
          const line = /** @type {Range} */ (/** @type {Selection} */ (getSelection()).getRangeAt(0)).getBoundingClientRect();
          const panel = /** @type {HTMLElement} */ (document.getElementById("palette")).getBoundingClientRect();
          return { line: [line.top, line.bottom], panel: [panel.top, panel.bottom], window: innerHeight };
        });
        const clear = (/** @type {Awaited<ReturnType<typeof seen>>} */ s) => (s.panel[0] >= s.line[1] || s.panel[1] <= s.line[0]) && s.panel[0] >= 0 && s.panel[1] <= s.window && s.panel[1] - s.panel[0] > 100;
        const caret = await page.evaluate(() => { const c = /** @type {HTMLElement} */ (document.querySelector(".cm-cursor-primary, .cm-cursor")); const r = c?.getBoundingClientRect(); return r ? [r.top, r.bottom] : null; });
        const at = async () => { const s = await seen(); return caret ? { ...s, line: caret } : s; };
        const first = await at();
        assert.ok(clear(first), `${height} px, ${word}: ${JSON.stringify(first)}`);
        await page.locator("#palette button[type=submit]").click();
        assert.ok(clear(await at()), `${height} px, ${word}, with a reason: ${JSON.stringify(await at())}`);
        await page.keyboard.press("Escape");
      }
    }, { viewport: { width: 1280, height } }, { text: LONG });
  }
});

test("TC-EDT-22 with a line about the word the button stands at its end in the text and in the XML, whatever the word, and the line keeps one row", () =>
  scene(async (page) => {
    /** @type {number[]} */
    const rights = [];
    for (const view of ["#view-text", "#view-xml"]) {
      await page.click(view);
      for (const word of ["haus", "XUI"]) {
        await caretAt(page, `${word}</w>`, 1);
        const at = await page.evaluate(() => {
          const [line, button] = ["word-line", "palette-button"].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect());
          return { right: Math.round(line.right - button.right), over: button.bottom - line.bottom, height: line.height };
        });
        assert.ok(at.over <= 0.5 && at.height < 40, JSON.stringify(at));
        rights.push(at.right);
      }
      await page.click("#palette-button");
      assert.equal(await page.locator("#palette").isVisible(), true);
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(rights, [0, 0, 0, 0]);
  }, { viewport: { width: 1280, height: 768 } }, { more: 'words: { ...base.words, field: { attribute: "lemma", label: "Lemma" } },' }));
