// The abilities an edition with words as elements switches on through its
// slots: marks on letters of a word (where in the action registry), a split
// that keeps a diverging reading (words.splitKeep), kept elements
// (words.keep), marks that depend on a value (textView.marks) and the written
// form of new elements (writtenForm). The edition is the trial edition
// test/editions/words with these slots added on the way to the browser, and
// the text is made up for the cases.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, press, sameWrites, save, startServer, status } from "./harness.mjs";
import { caretAt, editorText, selection } from "./scenario.mjs";

const EDITION = new URL("../editions/words/", import.meta.url);
const SOURCE = await readFile(new URL("edition/edition.js", EDITION), "utf8");
const SLOTS = `
export default {
  ...base,
  words: { ...base.words, readings: ["orig"], splitKeep: ["norm"], keep: ["lb", "anchor", "note"], field: { attribute: "norm", label: "Norm" } },
  textView: { ...base.textView, marks: { rs: "Name", hi: { label: "Hervorhebung", attribute: "rend", except: ["ligature"] } } },
  writtenForm: { attributeOrder: "alphabetical", block: true },
};
`;
const VIEWS = { views: ["xml", "text"], enabled: true };
const ACTIONS = {
  actions: [
    { id: "initial", label: "Initiale", key: "i", element: "hi", fixed: { rend: "initial" }, where: "inside", ...VIEWS },
    { id: "colour", label: "Farbe", key: "f", element: "hi", fixed: { rend: "red" }, where: "both", ...VIEWS },
    { id: "name", label: "Name", key: "n", element: "rs", fixed: { type: "person" }, attributes: [{ name: "ref", label: "Verweis", kind: "text", ask: true }], where: "around", ...VIEWS },
    { id: "phrase", label: "Wendung", key: "w", element: "seg", ...VIEWS },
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
        <w norm="Haus" orig="haus" xml:id="w1">haus</w>
        <w norm="Straße" orig="ſtraze" xml:id="w2">ſtraze</w>
        <pc>.</pc>
        <w norm="dem" orig="dem" xml:id="w3"><note type="hint">d</note>em</w>
        <w norm="aber" orig="aber" xml:id="w4">a<hi rend="ligature">be</hi>r</w>
        <lb n="2"/>
        <w norm="Garten" orig="garten" xml:id="w5">garten</w>
      </p>
    </body>
  </text>
</TEI>
`;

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

/** Opens the text in the text view, runs a case and closes it. @param {(app: Awaited<ReturnType<typeof openLetter>>) => Promise<void>} body @param {{ text?: string, actions?: any }} [options] */
async function scene(body, { text = TEXT, actions = ACTIONS } = {}) {
  const app = await openLetter(browser, server.origin, {
    bytes: Buffer.from(text, "utf8"),
    name: "letters.tei.xml",
    expected: [],
    async prepare(context) {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: SOURCE.replace("export default {", "const base = {") + SLOTS }));
      await context.route("**/edition/actions.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(actions) }));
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

/** The points left and right of the letters from `a` to `b` of the text of a word. @param {import("playwright").Page} page @param {string} word @param {number} a @param {number} b */
const points = (page, word, a, b) =>
  page.evaluate(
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
/** @param {import("playwright").Page} page @param {{ x: number, y: number }[]} between */
async function drag(page, [from, to]) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}
const chosen = async (/** @type {import("playwright").Page} */ page) => {
  const { from, to } = await selection(page);
  return (await editorText(page)).slice(from, to);
};
/** Waits until the document reads as expected, since an element is written once the schema has answered, and shows the difference where it never does. @param {import("playwright").Page} page @param {string} expected */
async function reads(page, expected) {
  for (let i = 0; i < 150 && (await editorText(page)) !== expected; i++) await page.waitForTimeout(100);
  assert.equal(await editorText(page), expected);
}
const offers = (/** @type {import("playwright").Page} */ page) => page.locator("#actions-items [data-action]:visible").evaluateAll((list) => list.map((b) => /** @type {HTMLElement} */ (b).dataset.action));
const pick = (/** @type {import("playwright").Page} */ page, /** @type {string} */ id) => page.click(`#actions [data-action="${id}"]`);

test("TC-EDT-18 the pointer selects a whole word, which the menu explains how to narrow, and with Alt held it selects letters, which get a mark", async () => {
  await scene(async (app) => {
    const { page } = app;
    const [a, b] = await points(page, "haus", 0, 1);
    await drag(page, await points(page, "haus", 0, 3));
    assert.equal(await chosen(page), '<w norm="Haus" orig="haus" xml:id="w1">haus</w>');
    await page.waitForSelector("#actions:visible");
    assert.deepEqual((await offers(page)).sort(), ["colour", "name", "phrase"]);
    assert.equal(await page.textContent("#actions-hint"), "Einzelne Buchstaben des Wortes wählst du, indem du beim Ziehen Alt hältst oder Umschalt+Alt+←, Umschalt+Alt+→ drückst.");
    // The drag starts in the selected word and must not move its text.
    await page.keyboard.press("Escape");
    await page.keyboard.down("Alt");
    await drag(page, [a, b]);
    await page.keyboard.up("Alt");
    assert.equal(await chosen(page), "h");
    await page.waitForSelector("#actions:visible");
    assert.deepEqual((await offers(page)).sort(), ["colour", "initial"]);
    assert.equal(await page.isVisible("#actions-hint"), false);
    await pick(page, "initial");
    const marked = TEXT.replace(">haus<", '><hi rend="initial">h</hi>aus<');
    await reads(page, marked);
    // The mark is drawn with its value, and the word keeps its attributes.
    assert.equal(await page.locator('.tv-el-hi[data-value="initial"]').textContent(), "h");
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(marked, "utf8")]);
    // The card of the mark opens by pointer and removes it to the byte.
    await page.hover(".tv-el-hi");
    await page.waitForSelector("#mark-card:visible");
    assert.equal(await page.textContent("#mark-card-title"), "Initiale");
    await page.click("#mark-card-remove");
    assert.equal(await editorText(page), TEXT);
  });
});

test("TC-EDT-18 the keyboard selects letters, applies a mark by its letter, reaches the mark and removes it", async () => {
  await scene(async ({ page }) => {
    await caretAt(page, ">garten<", 1);
    await page.keyboard.press("Shift+Alt+ArrowRight");
    await page.keyboard.press("Shift+Alt+ArrowRight");
    await page.keyboard.press("Shift+Alt+ArrowLeft");
    assert.equal(await chosen(page), "g");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:visible");
    await page.keyboard.press("i");
    const marked = TEXT.replace(">garten<", '><hi rend="initial">g</hi>arten<');
    await reads(page, marked);
    await caretAt(page, "g</hi>arten", 1);
    await page.keyboard.press("Enter");
    await page.waitForSelector("#mark-card:visible");
    await page.keyboard.press("Tab");
    await page.focus("#mark-card-remove");
    await page.keyboard.press("Enter");
    assert.equal(await editorText(page), TEXT);
  });
});

test("TC-EDT-18 letters over two words cover both words, an action for words refuses letters by its key, and letters are typed over with the reading in step", async () => {
  await scene(async ({ page }) => {
    const [from] = await points(page, "haus", 1, 2);
    const [, to] = await points(page, "ſtraze", 0, 2);
    await page.keyboard.down("Alt");
    await drag(page, [from, to]);
    await page.keyboard.up("Alt");
    assert.match(await chosen(page), /^<w norm="Haus"[^]*ſtraze<\/w>$/);
    await page.keyboard.press("Escape");
    await caretAt(page, ">haus<", 1);
    await page.keyboard.press("Shift+Alt+ArrowRight");
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:visible");
    await page.keyboard.press("n");
    assert.equal(await status(page), "„Name“ umschließt ganze Wörter und zeichnet keine einzelnen Buchstaben aus.");
    assert.equal(await editorText(page), TEXT);
    await page.keyboard.type("m");
    assert.equal(await editorText(page), TEXT.replace('orig="haus" xml:id="w1">haus<', 'orig="maus" xml:id="w1">maus<'));
  });
});

test("TC-EDT-18 without an action for the inside of a word Alt changes nothing about the selection of whole words, and the menu names no letters", async () => {
  const actions = { actions: ACTIONS.actions.map(({ where, ...a }) => ({ ...a })).filter((a) => a.id !== "colour") };
  await scene(
    async ({ page }) => {
      await page.keyboard.down("Alt");
      await drag(page, await points(page, "haus", 1, 2));
      await page.keyboard.up("Alt");
      assert.equal(await chosen(page), '<w norm="Haus" orig="haus" xml:id="w1">haus</w>');
      await page.waitForSelector("#actions:visible");
      assert.deepEqual((await offers(page)).sort(), ["initial", "name", "phrase"]);
      assert.equal(await page.isVisible("#actions-hint"), false);
    },
    { actions },
  );
});

test("TC-EDT-02 TC-EDT-03 an action around whole lines writes its tags on lines of their own with ordered attributes, after the schema check, and its removal restores the file", async () => {
  await scene(async (app) => {
    const { page } = app;
    const [from] = await points(page, "haus", 0, 1);
    const [, to] = await points(page, "ſtraze", 4, 6);
    await drag(page, [from, to]);
    await page.waitForSelector("#actions:visible");
    await pick(page, "name");
    await page.waitForSelector("#mark-dialog[open]");
    await page.locator("#mark-dialog input:visible").first().fill("#p1");
    assert.equal(await page.textContent("#mark-preview").then((s) => s?.startsWith('<rs ref="#p1" type="person">')), true);
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    const marked = TEXT.replace('<w norm="Haus"', '<rs ref="#p1" type="person">\n        <w norm="Haus"').replace("ſtraze</w>", "ſtraze</w>\n        </rs>");
    assert.equal(await editorText(page), marked);
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(marked, "utf8")]);
    await page.hover(".tv-el-rs");
    await page.waitForSelector("#mark-card:visible");
    await page.click("#mark-card-remove");
    assert.equal(await editorText(page), TEXT);
  });
});

test("TC-EDT-03 a direct action around a whole line and one undo leave the file as it was, also with CRLF line ends", async () => {
  const crlf = TEXT.replaceAll("\n", "\r\n");
  await scene(
    async (app) => {
      const { page } = app;
      await drag(page, await points(page, "garten", 1, 4));
      await page.waitForSelector("#actions:visible");
      await pick(page, "colour");
      const marked = crlf.replace('<w norm="Garten" orig="garten" xml:id="w5">garten</w>', '<hi rend="red">\r\n        <w norm="Garten" orig="garten" xml:id="w5">garten</w>\r\n        </hi>');
      await reads(page, marked);
      await save(page, /Gespeichert in/);
      sameWrites(await app.writes(), [Buffer.from(marked, "utf8")]);
      await page.focus(".cm-content");
      await page.keyboard.press("Control+z");
      await reads(page, crlf);
    },
    { text: crlf },
  );
});

test("TC-EDT-18 a split keeps the diverging norm on the first part and says so, Backspace restores it, and a word with a note stays", async () => {
  await scene(async ({ page }) => {
    await caretAt(page, ">ſtraze<", 2);
    await page.keyboard.press(" ");
    assert.equal(
      await editorText(page),
      TEXT.replace('<w norm="Straße" orig="ſtraze" xml:id="w2">ſtraze</w>', '<w norm="Straße" orig="ſ" xml:id="w2">ſ</w>\n        <w norm="traze" orig="traze" xml:id="w6">traze</w>'),
    );
    assert.match(await status(page), /^Geteilt: norm „Straße“ bleibt ganz bei „ſ“/);
    await page.keyboard.press("Backspace");
    assert.equal(await editorText(page), TEXT);
    assert.match(await status(page), /^Verbunden: norm bleibt „Straße“\. .*„traze“/);
    const at = TEXT.indexOf("em</w>");
    await drag(page, await page.evaluate(async (pos) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const [l, r] = [view.coordsAtPos(pos, 1), view.coordsAtPos(pos + 2, -1)];
      return [{ x: l.left + 1, y: (l.top + l.bottom) / 2 }, { x: r.right - 1, y: (r.top + r.bottom) / 2 }];
    }, at));
    assert.match(await chosen(page), /^<w norm="dem"[^]*em<\/w>$/);
    for (const key of ["Delete", "Backspace", "Control+x", "x"]) {
      await page.keyboard.press(key);
      assert.equal(await editorText(page), TEXT, key);
      assert.match(await status(page), /„dem“ enthält/, key);
    }
    // A word without a kept element is typed over as before.
    await drag(page, await points(page, "haus", 0, 4));
    await page.keyboard.press("x");
    assert.equal(await editorText(page), TEXT.replace('orig="haus" xml:id="w1">haus<', 'orig="x" xml:id="w1">x<'));
  });
});

/** Selects a word whole by the pointer. @param {import("playwright").Page} page @param {string} word */
async function pickWord(page, word) {
  await drag(page, await points(page, word, 0, word.length));
  assert.match(await chosen(page), new RegExp(`^<w [^>]*>${word}</w>$`));
}
/** The document with the text and the reading of a word replaced. @param {string} word @param {string} now */
const rewritten = (word, now) => TEXT.replace(new RegExp(`orig="${word}"( xml:id="\\w+")>${word}<`), `orig="${now}"$1>${now}<`);

test("TC-EDT-18 typing over a selected word writes every letter, also where the first, the last or all of them agree with the word, and one undo restores the file", { timeout: 60000 }, async () => {
  await scene(async ({ page }) => {
    for (const [word, typed] of [["haus", "hof"], ["haus", "h"], ["haus", "s"], ["haus", "maus"], ["haus", "haus"], ["haus", "hauses"], ["garten", "gen"], ["garten", "garten"], ["haus", "<b"], ["haus", ">"]]) {
      const label = `${typed} over ${word}`;
      await pickWord(page, word);
      await page.keyboard.type(typed);
      const written = typed.replace("<", "&lt;").replace(">", "&gt;");
      const now = await editorText(page);
      const [, orig, text] = new RegExp(`orig="([^"]*)" xml:id="${word === "haus" ? "w1" : "w5"}">([^]*?)</w>`).exec(now) ?? [];
      assert.equal(text, written, label);
      assert.equal(orig.replace("&gt;", ">"), written.replace("&gt;", ">"), label);
      assert.equal(now.replace(`orig="${orig}"`, `orig="${word}"`).replace(`>${text}</w>`, `>${word}</w>`), TEXT, label);
      assert.doesNotMatch(await status(page), /Nichts/, label);
      if (now !== TEXT) await page.keyboard.press("Control+z");
      assert.equal(await editorText(page), TEXT, `undo of ${label}`);
      // Another place of the caret ends the group of the undo history.
      await caretAt(page, ">ſtraze<", 1);
      await page.waitForTimeout(600);
    }
  });
});

test("TC-EDT-18 a composition over a selected word and a paste over it write what they hold, with the reading in step", { timeout: 60000 }, async () => {
  await scene(async (app) => {
    const { page } = app;
    // The browser's own input method interface stands in for one of the system: each step replaces the composed text.
    const cdp = await page.context().newCDPSession(page);
    for (const steps of [["h", "ho", "hof"], ["s", "sa", "sä"], ["h", "ha", "hau", "haus"], ["ä"]]) {
      const last = /** @type {string} */ (steps.at(-1));
      await pickWord(page, "haus");
      for (const text of steps) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      await cdp.send("Input.insertText", { text: last });
      await reads(page, rewritten("haus", last));
      for (let i = 0; i < 4 && (await editorText(page)) !== TEXT; i++) await page.keyboard.press("Control+z");
      assert.equal(await editorText(page), TEXT, last);
      await caretAt(page, ">ſtraze<", 1);
      await page.waitForTimeout(600);
    }
    for (const text of ["hof", "s", "haus", "hauses"]) {
      await pickWord(page, "haus");
      await page.evaluate((t) => {
        const data = new DataTransfer();
        data.setData("text/plain", t);
        document.querySelector(".cm-content")?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, text);
      assert.equal(await editorText(page), rewritten("haus", text), text);
      if (text !== "haus") await page.keyboard.press("Control+z");
      assert.equal(await editorText(page), TEXT, `undo of ${text}`);
      await caretAt(page, ">ſtraze<", 1);
    }
  });
});

test("TC-EDT-18 typing over letters selected inside a word writes every letter", async () => {
  await scene(async ({ page }) => {
    await caretAt(page, ">garten<", 1);
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+Alt+ArrowRight");
    assert.equal(await chosen(page), "gart");
    await page.keyboard.type("gat");
    assert.equal(await editorText(page), rewritten("garten", "gaten"));
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
  });
});

test("the overview of shortcuts names the keys that select letters", async () => {
  await scene(async ({ page }) => {
    await press(page, "#keys-button");
    const row = page.locator("#keys-list dt", { hasText: "Umschalt+Alt+←" });
    assert.equal(await row.count(), 1);
    assert.match(await page.textContent("#keys-list") ?? "", /einzelne Buchstaben eines Wortes/);
  });
});

test("TC-EDT-18 TC-NFR-05 the note on a split stays once the check has answered and while the same word is typed on, and goes with the next edit elsewhere, an undo or its button", { timeout: 60000 }, async () => {
  await scene(async ({ page }) => {
    const answered = async () => {
      await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt");
      await page.waitForTimeout(1000);
      await page.waitForFunction(() => document.getElementById("wf-label")?.textContent === "Wohlgeformt");
    };
    const split = async () => {
      await caretAt(page, ">ſtraze<", 2);
      await page.keyboard.press(" ");
      assert.match(await status(page), /^Geteilt: norm „Straße“/);
    };
    const height = () => page.locator("#editor").evaluate((e) => e.getBoundingClientRect().height);
    await answered();
    const before = await height();
    await split();
    assert.equal(await height(), before);
    await answered();
    assert.match(await status(page), /^Geteilt: norm „Straße“/, "the check leaves the note");
    assert.equal(await height(), before, "neither the note nor the check moves the text");
    assert.equal(await page.locator("#word-line").isVisible(), true);
    // The line is too short for the note, which its button shows in full.
    const whole = page.getByRole("button", { name: "Ganzen Hinweis zeigen" });
    await whole.press("Enter");
    assert.equal(await whole.getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator(".status-note p").evaluate((p) => p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight + 1), true);
    await whole.press("Enter");
    assert.equal(await height(), before);
    await page.focus(".cm-content");
    await page.keyboard.type("s");
    await answered();
    assert.match(await status(page), /^Geteilt: norm „Straße“/, "typing on in the word leaves the note");

    // The note asks to check norm at the word, so the change of it in the word line leaves the note.
    await page.keyboard.press("F2");
    await page.fill("#word-field-input", "Straßen");
    await page.keyboard.press("Enter");
    assert.match(await status(page), /^Geteilt: norm „Straße“/, "a value written at the word leaves the note");

    await caretAt(page, ">garten<", 3);
    await page.keyboard.type("x");
    assert.equal(await status(page), "", "an edit of another word ends it");

    await caretAt(page, ">haus<", 3);
    await page.keyboard.press(" ");
    assert.match(await status(page), /^Geteilt: norm „Haus“/);
    await page.keyboard.press("Control+z");
    assert.doesNotMatch(await status(page), /Geteilt/, "an undo ends it");

    await caretAt(page, ">haus<", 3);
    await page.keyboard.press(" ");
    await answered();
    await page.getByRole("button", { name: "Hinweis schließen" }).press("Enter");
    assert.equal(await status(page), "", "its button ends it");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#editor")), true, "and gives the focus back to the text");

    await caretAt(page, ">gaxrten<", 3);
    await page.keyboard.press(" ");
    assert.match(await status(page), /^Geteilt/);
    await page.click("#docs-button");
    await page.locator("dialog[open] button", { hasText: "Verwerfen" }).click();
    await answered();
    assert.doesNotMatch(await status(page), /Geteilt/, "and so does another document");
  });
});
