// Paired readings in the page: an abbreviation with its expansion and an
// error with its correction, set by pointer and by keyboard, changed and
// removed at the card of either reading (js/pairs.js, words.normalised). The
// edition is the trial edition test/editions/words with these slots added on
// the way to the browser, and the text is made up for the cases.

import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, sameWrites, save, startServer, status } from "./harness.mjs";
import { caretAt, editorText } from "./scenario.mjs";

const EDITION = new URL("../editions/words/", import.meta.url);
const SOURCE = await readFile(new URL("edition/edition.js", EDITION), "utf8");
const SLOTS = `
export default {
  ...base,
  words: { ...base.words, readings: ["orig"], splitKeep: ["norm"], keep: ["lb", "anchor"], field: { attribute: "norm", label: "Normalform" }, normalised: { attribute: "norm", letters: { ſ: "s" } } },
  textView: { ...base.textView, marks: { abbr: "Abkürzung", expan: "Auflösung", sic: "Fehler", corr: "Berichtigung" } },
  writtenForm: { attributeOrder: "alphabetical", block: true },
};
`;
const VIEWS = { views: ["xml", "text"], where: "both", enabled: true };
const ACTIONS = {
  actions: [
    { id: "abbreviation", label: "Abkürzung auflösen", key: "a", element: "abbr", within: "choice", pair: { element: "expan", label: "Auflösung" }, ...VIEWS },
    { id: "error", label: "Fehler korrigieren", key: "f", element: "sic", within: "choice", pair: { element: "corr", label: "Berichtigung", empty: true }, ...VIEWS },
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
        <w norm="sagē" orig="ſagē" xml:id="w1">ſagē</w>
        <w norm="Haus" orig="hauſ" xml:id="w2">hauſ</w>
        <w norm="gartem" orig="gartem" xml:id="w3">gartem</w>
        <pc>.</pc>
        <lb n="2"/>
        <w norm="tor" orig="tor" xml:id="w4">tor</w>
        <w norm="wald" orig="wald" xml:id="w5">wald</w>
      </p>
    </body>
  </text>
</TEI>
`;
const EXPANDED = TEXT.replace(
  '<w norm="sagē" orig="ſagē" xml:id="w1">ſagē</w>',
  `<w norm="sagen" orig="ſagē" xml:id="w1">ſag<choice>
            <abbr>ē</abbr>
            <expan>en</expan>
          </choice>
        </w>`,
);
const CORRECTED = TEXT.replace(
  '<w norm="gartem" orig="gartem" xml:id="w3">gartem</w>',
  `<w norm="garten" orig="gartem" xml:id="w3">
          <choice>
            <sic>gartem</sic>
            <corr>garten</corr>
          </choice>
        </w>`,
);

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

/** Opens a text in the text view, runs a case and closes it. @param {(app: Awaited<ReturnType<typeof openLetter>>) => Promise<void>} body @param {string} [text] */
async function scene(body, text = TEXT) {
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(text, "utf8"),
    name: "pairs.tei.xml",
    expected: [],
    async prepare(context) {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: SOURCE.replace("export default {", "const base = {") + SLOTS }));
      await context.route("**/edition/actions.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(ACTIONS) }));
    },
  });
  try {
    await app.page.click("#view-text");
    await app.page.waitForSelector(".cm-textview");
    await body(app);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
}
/** Selects letters of a text by dragging with the pointer. @param {import("playwright").Page} page @param {string} word @param {number} a @param {number} b */
async function drag(page, word, a, b) {
  const [from, to] = await page.evaluate(
    async ([w, x, y]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const at = view.state.doc.toString().indexOf(`>${w}<`) + 1;
      const l = view.coordsAtPos(at + Number(x), 1);
      const r = view.coordsAtPos(at + Number(y), -1);
      return [{ x: l.left + 1, y: (l.top + l.bottom) / 2 }, { x: r.right - 1, y: (r.top + r.bottom) / 2 }];
    },
    /** @type {[string, number, number]} */ ([word, a, b]),
  );
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}
/** Waits until the document reads as expected, and shows the difference where it never does. @param {import("playwright").Page} page @param {string} expected */
async function reads(page, expected) {
  for (let i = 0; i < 150 && (await editorText(page)) !== expected; i++) await page.waitForTimeout(100);
  assert.equal(await editorText(page), expected);
}
const pick = async (/** @type {import("playwright").Page} */ page, /** @type {string} */ id) => {
  await page.waitForSelector("#actions:visible");
  await page.click(`#actions [data-action="${id}"]`);
  await page.waitForSelector("#mark-dialog[open]");
};
const card = async (/** @type {import("playwright").Page} */ page, /** @type {string} */ mark) => {
  await page.mouse.move(5, 5);
  await page.hover(mark);
  await page.waitForSelector("#mark-card:visible");
};
const field = "#mark-dialog #mark-fields input";
/** A picture for a person to judge, where PAIR_SHOTS names a folder. @param {import("playwright").Page} page @param {string} name */
async function shot(page, name) {
  const folder = process.env.PAIR_SHOTS;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png` });
  const wide = /** @type {{ width: number, height: number }} */ (page.viewportSize());
  await page.setViewportSize({ width: 360, height: 740 });
  await page.screenshot({ path: `${folder}/${name}-narrow.png` });
  await page.setViewportSize(wide);
}

test("TC-EDT-18 letters selected with Alt get an expansion, the word its normalised reading, one undo takes both back, and the card removes them to the byte", async () => {
  await scene(async (app) => {
    const { page } = app;
    await page.keyboard.down("Alt");
    await drag(page, "ſagē", 3, 4);
    await page.keyboard.up("Alt");
    await pick(page, "abbreviation");
    assert.equal(await page.textContent("#mark-title"), "Abkürzung auflösen");
    assert.equal(await page.textContent("#mark-text"), "ē");
    assert.equal(await page.inputValue(field), "ē", "without a better source the field starts with the first reading");
    await page.fill(field, "en");
    assert.equal(await page.textContent("#mark-preview"), "<choice><abbr>ē</abbr><expan>en</expan></choice>");
    assert.equal(await page.textContent("#mark-fields .field-hint"), "Normalform des Wortes wird „sagen“.");
    await shot(page, "dialog");
    await page.click("#mark-apply");
    await reads(page, EXPANDED);
    await shot(page, "text");
    assert.equal(await page.locator(".tv-second").textContent(), "en");
    await page.keyboard.press("Control+z");
    await reads(page, TEXT);
    await page.keyboard.press("Control+y");
    await reads(page, EXPANDED);
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(EXPANDED, "utf8")]);
    await card(page, ".tv-el-expan");
    assert.equal(await page.textContent("#mark-card-title"), "Abkürzung");
    assert.deepEqual(await page.locator("#mark-card .mark-card-line").allTextContents(), ["Abkürzung: ē", "Auflösung: en"]);
    assert.equal(await page.isVisible("#mark-card-outer"), false);
    await shot(page, "card");
    await page.click("#mark-card-remove");
    await reads(page, TEXT);
    assert.equal(await status(page), "Normalform des Wortes wird „sagē“.");
  });
});

test("TC-EDT-18 a pair opened at its card and closed without a change leaves the file, another reading changes it and its word alone", async () => {
  await scene(async ({ page }) => {
    for (const mark of [".tv-el-abbr", ".tv-el-expan"]) {
      await card(page, mark);
      await page.click("#mark-card-change");
      await page.waitForSelector("#mark-dialog[open]");
      assert.equal(await page.inputValue(field), "en");
      assert.equal(await page.textContent("#mark-apply"), "Ändern");
      await page.click("#mark-apply");
      assert.equal(await editorText(page), EXPANDED);
    }
    await card(page, ".tv-el-abbr");
    await page.click("#mark-card-change");
    await page.fill(field, "em");
    await page.keyboard.press("Enter");
    await reads(page, EXPANDED.replace(">en<", ">em<").replace('norm="sagen"', 'norm="sagem"'));
  }, EXPANDED);
});

test("TC-EDT-18 a whole word is corrected by the keyboard alone, and its card opens with Enter", async () => {
  await scene(async ({ page }) => {
    await caretAt(page, ">gartem<", 1);
    for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+Alt+ArrowRight");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:visible");
    await page.keyboard.press("f");
    await page.waitForSelector("#mark-dialog[open]");
    // The field has the focus with its value selected, so the correction is typed at once.
    await page.keyboard.type("garten");
    await page.keyboard.press("Enter");
    await reads(page, CORRECTED);
    await caretAt(page, "<sic>gartem", 8);
    await page.keyboard.press("Enter");
    await page.waitForSelector("#mark-card:visible");
    await page.focus("#mark-card-remove");
    await page.keyboard.press("Enter");
    await reads(page, TEXT);
  });
});

test("TC-EDT-18 a word chosen whole by the pointer gets the pair inside it, and a normalised reading set by hand stays and is named", async () => {
  await scene(async ({ page }) => {
    await drag(page, "hauſ", 0, 4);
    await pick(page, "error");
    assert.equal(await page.inputValue(field), "Haus", "the field starts with what the word reads already");
    await page.fill(field, "hof");
    assert.equal(await page.textContent("#mark-fields .field-hint"), "Normalform des Wortes bleibt „Haus“, denn der Wert folgt nicht aus dem Text. Aus der Lesung ergäbe sich „hof“.");
    await page.click("#mark-apply");
    await reads(page, TEXT.replace('xml:id="w2">hauſ</w>', 'xml:id="w2">\n          <choice>\n            <sic>hauſ</sic>\n            <corr>hof</corr>\n          </choice>\n        </w>'));
    assert.equal(await status(page), "Normalform des Wortes bleibt „Haus“, denn der Wert folgt nicht aus dem Text. Aus der Lesung ergäbe sich „hof“.");
  });
});

test("TC-EDT-18 several words get one pair around them on lines of its own, once the schema allows it", async () => {
  await scene(async ({ page }) => {
    const word = async (/** @type {string} */ w, /** @type {number} */ a) =>
      page.evaluate(async ([text, at]) => {
        const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
        const r = view.coordsAtPos(view.state.doc.toString().indexOf(`>${text}<`) + 1 + Number(at), 1);
        return { x: r.left + 1, y: (r.top + r.bottom) / 2 };
      }, /** @type {[string, number]} */ ([w, a]));
    const [from, to] = [await word("tor", 0), await word("wald", 3)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await pick(page, "error");
    await page.fill(field, "Torwald");
    await page.click("#mark-apply");
    const pair = TEXT.replace('<w norm="tor"', '<choice>\n          <sic>\n        <w norm="tor"').replace("wald</w>", "wald</w>\n          </sic>\n          <corr>Torwald</corr>\n        </choice>");
    await reads(page, pair);
    await card(page, ".tv-el-corr");
    await page.click("#mark-card-remove");
    await reads(page, TEXT);
  });
});

test("TC-EDT-18 a place that has a pair takes no second one of its kind, an empty expansion is refused and an empty correction is not", async () => {
  await scene(async ({ page }) => {
    await page.keyboard.down("Alt");
    await drag(page, "en", 0, 2);
    await page.keyboard.up("Alt");
    await page.waitForSelector("#actions:visible");
    await page.click('#actions [data-action="abbreviation"]');
    assert.match(await status(page), /^Hier steht schon eine zweite Lesung\./);
    assert.equal(await editorText(page), EXPANDED);
    await drag(page, "tor", 0, 3);
    await pick(page, "abbreviation");
    await page.fill(field, "");
    await page.click("#mark-apply");
    assert.equal(await page.isVisible("#mark-dialog"), true);
    assert.equal(await page.textContent("#mark-status"), "Bitte „Auflösung“ angeben.");
    await page.click("#mark-cancel");
    assert.equal(await editorText(page), EXPANDED);
    await drag(page, "wald", 0, 4);
    await pick(page, "error");
    await page.fill(field, "");
    await page.click("#mark-apply");
    assert.ok((await editorText(page)).includes("<corr></corr>"));
    assert.ok((await editorText(page)).includes('norm="" orig="wald"'));
  }, EXPANDED);
});

test("TC-EDT-18 typing in the second reading in the text takes the normalised reading along", async () => {
  await scene(async ({ page }) => {
    await caretAt(page, ">en<", 3);
    await page.keyboard.type("t");
    await reads(page, EXPANDED.replace(">en<", ">ent<").replace('norm="sagen"', 'norm="sagent"'));
  }, EXPANDED);
});
