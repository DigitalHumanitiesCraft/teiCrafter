// The word model of the text view (TC-EDT-18) in the trial edition
// test/editions/words, whose slot words names w, pc and @lemma as the reading
// kept in step, beside the SZD edition, which sets no word model.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, offered, openEditor, openLetter, press, sameWrites, save, startServer, status } from "./harness.mjs";
import { caretAt, editorText, selectText, selection } from "./scenario.mjs";

const EDITION = fileURLToPath(new URL("../editions/words/", import.meta.url));
const BYTES = await readFile(new URL("../editions/words/data/words.tei.xml", import.meta.url));
const TEXT = BYTES.toString("utf8");
const options = { bytes: BYTES, name: "words.tei.xml", expected: [] };

/** @type {Awaited<ReturnType<typeof startServer>>} */
let words;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let szd;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  words = await startServer(EDITION);
  szd = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await words?.close();
  await szd?.close();
});

/** Drags the pointer from inside the text of one word to inside another, as a person selects in the text view. @param {import("playwright").Page} page @param {string} a @param {string} b */
async function drag(page, a, b) {
  const [from, to] = await page.evaluate(
    async ([x, y]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      const start = text.indexOf(`>${x}<`) + 2;
      const end = text.indexOf(`>${y}<`, start - 2) + y.length;
      const left = view.coordsAtPos(start, 1);
      const right = view.coordsAtPos(end, -1);
      return [{ x: left.left + 1, y: (left.top + left.bottom) / 2 }, { x: right.left - 1, y: (right.top + right.bottom) / 2 }];
    },
    [a, b],
  );
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test("TC-EDT-18 typing keeps @lemma in step, a space divides a word, Backspace joins two, and the saved file differs only there", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    await caretAt(page, 'lemma="zu">zu</w>', 'lemma="zu">zu'.length);
    await page.keyboard.type("m");
    let expected = TEXT.replace('<w xml:id="w6" lemma="zu">zu</w>', '<w xml:id="w6" lemma="zum">zum</w>');
    assert.equal(await editorText(page), expected);
    await caretAt(page, 'lemma="Januar">Januar', 'lemma="Januar">Jan'.length);
    await page.keyboard.press(" ");
    expected = expected.replace('<w xml:id="w16" lemma="Januar">Januar</w>', '<w xml:id="w16" lemma="Jan">Jan</w> <w xml:id="w18" lemma="uar">uar</w>');
    assert.equal(await editorText(page), expected);
    // The caret stands at the start of „uar“, and Backspace joins the two parts again.
    await page.keyboard.press("Backspace");
    expected = expected.replace('<w xml:id="w16" lemma="Jan">Jan</w> <w xml:id="w18" lemma="uar">uar</w>', '<w xml:id="w16" lemma="Januar">Januar</w>');
    assert.equal(await editorText(page), expected);
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(expected, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 a single word dragged over part of its text is selected whole and wrapped around its element", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    await drag(page, "ſeinem", "ſeinem");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    const one = '<w xml:id="w7" lemma="sein">ſeinem</w>';
    // A passage with markup is written once the schema has answered.
    const expected = TEXT.replace(one, `<persName>${one}</persName>`);
    for (const started = Date.now(); Date.now() - started < 30000 && (await editorText(page)) !== expected; ) await page.waitForTimeout(100);
    assert.equal(await editorText(page), expected);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 without the slot words a space typed inside a word is written as a space", async () => {
  const app = await openLetter(browser, szd.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    await caretAt(page, 'lemma="Januar">Januar', 'lemma="Januar">Jan'.length);
    await page.keyboard.press(" ");
    assert.equal(await editorText(page), TEXT.replace(">Januar<", ">Jan uar<"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 the reading of a word is changed in the one dialog of the elements around the caret: Enter applies it in one undo step and Escape leaves it", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    const open = async () => {
      await caretAt(page, ">karl</w>", ">ka".length);
      await page.keyboard.press("Control+.");
      await page.waitForSelector("#actions:not([hidden])");
      await page.locator("#actions [data-around='word']").click();
      await page.waitForSelector("#mark-dialog[open]");
    };
    await open();
    await page.fill("#mark-lemma", "Carolus");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    const changed = TEXT.replace('lemma="Karl"', 'lemma="Carolus"');
    assert.equal(await editorText(page), changed);
    await open();
    await page.fill("#mark-lemma", "Karolus");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    assert.equal(await editorText(page), changed);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 Shift and the arrow keys extend a selection word by word, and a word chosen by double click is typed over", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    await caretAt(page, 'lemma="Karl">karl', 'lemma="Karl">ka'.length);
    // The first press covers „karl“, the second the space, the third „der“.
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
    const { from, to } = await selection(page);
    assert.equal(TEXT.slice(from, to), '<w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w>');
    const [x, y] = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const box = view.coordsAtPos(view.state.doc.toString().indexOf(">Januar<") + 3, 1);
      return [box.left, (box.top + box.bottom) / 2];
    });
    await page.mouse.dblclick(x, y);
    await page.keyboard.type("Feber");
    assert.equal(await editorText(page), TEXT.replace('lemma="Januar">Januar', 'lemma="Feber">Feber'));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

const SPEECH = await readFile(new URL("../editions/words/data/speech.tei.xml", import.meta.url));

test("TC-EDT-18 the empty parts of a contraction are boxes; Shift and an arrow key select one, and its lemma is changed in the dialog of the elements around it", async () => {
  const app = await openLetter(browser, words.origin, { bytes: SPEECH, name: "speech.tei.xml", expected: [] });
  try {
    const { page } = app;
    const text = SPEECH.toString("utf8");
    await page.click("#view-text");
    await page.waitForSelector(".cm-content .tv-wordpart");
    assert.equal(await page.locator(".cm-content .tv-wordpart").count(), 2);
    await caretAt(page, ">del<", 4);
    await page.keyboard.press("Shift+ArrowRight");
    const part = '<w lemma="de" pos="ADP"/>';
    let { from, to } = await selection(page);
    assert.equal(text.slice(from, to), part);
    // A second press takes the other part as well, and Shift and the left arrow key give back the first alone.
    await page.keyboard.press("Shift+ArrowRight");
    ({ from, to } = await selection(page));
    assert.equal(text.slice(from, to), `${part}<w lemma="el" pos="DET"/>`);
    await page.keyboard.press("Shift+ArrowLeft");
    ({ from, to } = await selection(page));
    assert.equal(text.slice(from, to), part);
    await page.keyboard.press("Control+.");
    await page.waitForSelector("#actions:not([hidden])");
    await page.locator("#actions [data-around='word']").click();
    await page.waitForSelector("#mark-dialog[open]");
    await page.fill("#mark-lemma", "del");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    assert.equal(await editorText(page), text.replace(part, '<w lemma="del" pos="ADP"/>'));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 the XML view folds xml:id and facs into a # on their element, shows those of the element at the caret, and shows all by its switch", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.waitForSelector(".cm-content .cm-fold-ids");
    const visible = () => page.$eval(".cm-content", (el) => el.textContent ?? "");
    const folded = await visible();
    assert.ok(!folded.includes('xml:id="w3"') && !folded.includes('facs="#z1"'), "identifiers are folded");
    assert.match(await page.locator(".cm-content .cm-fold-ids").first().getAttribute("title") ?? "", /facs: #z1/);
    await caretAt(page, 'lemma="Karl">karl', 'lemma="Karl">ka'.length);
    await page.waitForFunction(() => document.querySelector(".cm-content")?.textContent?.includes('xml:id="w3"'));
    assert.ok(!(await visible()).includes('xml:id="w4"'));
    await press(page, "#ids-toggle");
    assert.equal(await page.getAttribute("#ids-toggle", "aria-pressed"), "true");
    assert.ok((await visible()).includes('xml:id="w4"'));
    assert.equal(await editorText(page), TEXT, "folding changes the display only");
    await page.click("#view-text");
    assert.ok(!(await offered(page, "#ids-toggle")));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 an element whose folded attributes stand on lines of their own opens and folds without an error", async () => {
  const bytes = Buffer.from(TEXT.replace('<lb n="3" facs="#z3"/>', '<lb n="3" xml:id="l3"\n          facs="#z3"/>'), "utf8");
  const app = await openLetter(browser, words.origin, { ...options, bytes });
  try {
    const { page } = app;
    await page.waitForSelector(".cm-content .cm-fold-ids");
    assert.ok(!(await page.$eval(".cm-content", (el) => el.textContent ?? "")).includes('facs="#z3"'));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 a document opened from the site or dropped together with the file of reserved indices gives a divided word an identifier above them", { timeout: 60000 }, async () => {
  const RESERVED = await readFile(new URL("../editions/words/data/reserved.json", import.meta.url), "utf8");
  const divided = TEXT.replace('<w xml:id="w16" lemma="Januar">Januar</w>', '<w xml:id="w16" lemma="Jan">Jan</w> <w xml:id="w40" lemma="uar">uar</w>');
  /** Divides „Januar“ in the text view. @param {import("playwright").Page} page */
  const divide = async (page) => {
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("words.tei.xml"), null, { timeout: 15000 }).catch(async (err) => {
      throw new Error(`not opened: ${await page.evaluate(() => [document.getElementById("doc-meta")?.textContent, document.getElementById("xml-status")?.textContent, !!document.querySelector("dialog:modal")].join(" | "))}`, { cause: err });
    });
    await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Prüfe …");
    await page.click("#view-text");
    await page.waitForSelector(".cm-content");
    await caretAt(page, 'lemma="Januar">Januar', 'lemma="Januar">Jan'.length);
    await page.keyboard.press(" ");
  };
  const site = await openEditor(browser, words.origin, { ...options, path: "/?doc=data/words.tei.xml" });
  try {
    await divide(site.page);
    assert.equal(await editorText(site.page), divided);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
  const dropped = await openEditor(browser, words.origin, options);
  try {
    const { page } = dropped;
    // The start page shows once the editor has set up its file handling, which a drop needs.
    await page.waitForSelector("#start", { state: "visible" });
    await page.evaluate(
      ({ files }) => {
        const transfer = new DataTransfer();
        for (const [name, text] of Object.entries(files)) transfer.items.add(new File([text], name));
        window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      },
      { files: { "reserved.json": RESERVED, "words.tei.xml": TEXT } },
    );
    await divide(page);
    assert.equal(await editorText(page), divided);
    assert.deepEqual(dropped.errors, []);
  } finally {
    await dropped.close();
  }
});

test("TC-EDT-18 the XML view deletes no folded attribute unseen, a click on # unfolds its element, and a long start tag above the visible part is folded", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.waitForSelector(".cm-content .cm-fold-ids");
    const visible = () => page.$eval(".cm-content", (el) => el.textContent ?? "");
    // A selection from the text of „karl“ into the text of „groß“ holds the folded xml:id of „der“ and of „groß“.
    const span = '>karl</w> <w xml:id="w4" lemma="der">der</w><anchor xml:id="c1"/> <w xml:id="w5" lemma="groß">gro';
    await selectText(page, span, 2, span.length - 3);
    await page.keyboard.press("Delete");
    assert.equal(await editorText(page), TEXT, "nothing is deleted");
    assert.match(await status(page), /eingeklappte Attribute/);
    await page.keyboard.type("x");
    assert.equal(await editorText(page), TEXT, "typing over the selection deletes nothing either");
    // A deletion within one tag whose attributes show goes ahead.
    await caretAt(page, 'lemma="Karl">karl', 'lemma="Karl">kar'.length);
    await page.keyboard.press("Backspace");
    assert.equal(await editorText(page), TEXT.replace(">karl<", ">kal<"));
    await page.keyboard.press("Control+z");
    // A line moved with its keys loses nothing and goes ahead.
    await caretAt(page, 'lemma="Nizza">Nizza', 'lemma="Nizza">Ni'.length);
    await page.keyboard.press("Alt+ArrowUp");
    assert.notEqual(await editorText(page), TEXT);
    assert.equal((await editorText(page)).length, TEXT.length);
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    // A click on # shows the attributes of its element.
    await caretAt(page, "<teiHeader>");
    assert.ok(!(await visible()).includes('xml:id="w9"'));
    await page.locator('.cm-content .cm-fold-ids[title="xml:id: w9"]').click();
    await page.waitForFunction(() => document.querySelector(".cm-content")?.textContent?.includes('xml:id="w9"'));
    // A start tag longer than the margin read before the visible part, whose start lies far above it, is still folded.
    const lines = Array.from({ length: 400 }, (_, i) => `\n          a${i}="${i}"`).join("");
    await page.evaluate(async (extra) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
      const text = view.state.doc.toString();
      const at = text.indexOf('<w xml:id="w13"') + 2;
      view.dispatch({ changes: { from: at, insert: `${extra}\n          ` } });
      const end = view.state.doc.toString().indexOf('xml:id="w13"');
      view.dispatch({ selection: { anchor: 0 }, effects: EditorView.scrollIntoView(end, { y: "start" }) });
    }, lines);
    await page.waitForFunction(() => document.querySelector(".cm-content")?.textContent?.includes('a399="399"'));
    const shown = await visible();
    assert.ok(!shown.includes('a0="0"') && shown.includes('lemma="Nizza"'), "the start of the tag lies outside the drawn part");
    assert.ok(!shown.includes('xml:id="w13"'), "its identifier is folded");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
