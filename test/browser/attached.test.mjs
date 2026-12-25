// The sheet of the attached document (slot attached) on the trial edition
// under test/editions/drawings: a region chosen in the image or in the list
// shows its entry and marks its passage, the image keeps its page while a
// region is chosen, the caret names the regions of its passage, and what is
// missing is said. The edition under test/editions/images, which leaves the
// slot out, offers no sheet and lets no region be chosen.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { filesOf, folderPicker, FONTS, launch, openEditor, save, startServer, WIDE_FONT } from "./harness.mjs";

const DRAWINGS = join(import.meta.dirname, "..", "editions", "drawings");
const IMAGES = join(import.meta.dirname, "..", "editions", "images");

/** @type {import("playwright").Browser} */
let browser;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
before(async () => {
  browser = await launch();
  server = await startServer(DRAWINGS);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** Opens the first part of the notebook in the text view, with the sheet open. @param {Parameters<typeof openEditor>[2]} [options] */
async function openSheet(options = {}) {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/garden-1.xml", expected: [], ...options });
  const { page } = app;
  await page.waitForFunction(() => document.querySelectorAll('#viewer .zones polygon[data-region="z_rose"]').length === 1);
  await page.click("#view-text");
  await page.waitForSelector(".tv-page, .cm-line");
  await page.click("#image-sheet-button");
  await page.waitForSelector("#image-sheet .image-item");
  return app;
}
test("on a phone the document with regions in its image is read without the sheet, and turning the page raises no error", { timeout: 60000 }, async () => {
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/garden-1.xml", device: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
  const { page, errors } = app;
  try {
    await page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text");
    assert.equal(await page.isVisible("#image-sheet-button"), false);
    await page.tap("#show-facs");
    await page.waitForFunction(() => document.querySelectorAll('#viewer .zones polygon[data-region="z_rose"]').length === 1);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

/** What the sheet shows, with what its fields hold. @param {import("playwright").Page} page */
const sheetText = (page) =>
  page.evaluate(() => {
    const fields = [.../** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('#image-sheet :is(input[type="text"], textarea, select)'))];
    return [/** @type {HTMLElement} */ (document.querySelector("#image-sheet .image-scroll")).innerText, .../** @type {any[]} */ (fields).map((f) => (f.selectedOptions ? f.selectedOptions[0].label : f.value)), /** @type {HTMLElement} */ (document.querySelector("#image-sheet > .status")).innerText].join("\n");
  });
/** Waits until the sheet holds a text, and gives what it holds otherwise. @param {import("playwright").Page} page @param {string} text */
async function sheetHas(page, text) {
  let now = "";
  for (const end = Date.now() + 8000; Date.now() < end; await page.waitForTimeout(50)) if ((now = await sheetText(page)).includes(text)) return;
  assert.fail(`the sheet lacks ${JSON.stringify(text)}: ${JSON.stringify(now)}`);
}
/** The text of the passage marked in the editor, without the numbers of its lines. @param {import("playwright").Page} page */
const marked = (page) => page.$$eval(".cm-image-passage", (els) => els.map((e) => /** @type {HTMLElement} */ (e).innerText).join(" ").replace(/\d+/g, "").replace(/\s+/g, " ").trim());
/** Waits until the regions drawn as chosen are these, since another page draws its regions once its image is there. @param {import("playwright").Page} page @param {string[]} want */
async function chosenAre(page, want) {
  const now = () => page.$$eval("#viewer polygon[data-chosen]", (els) => els.map((p) => /** @type {SVGElement} */ (p).dataset.region));
  for (const end = Date.now() + 5000; Date.now() < end && String(await now()) !== String(want); ) await page.waitForTimeout(50);
  assert.deepEqual(await now(), want);
}
/** Clicks in the middle of a region, once the image rests. @param {import("playwright").Page} page @param {string} id */
async function clickRegion(page, id) {
  const middle = async () => {
    const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator(`#viewer polygon[data-region="${id}"]`).boundingBox());
    return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  };
  let at = await middle();
  for (let still = 0; still < 3; ) {
    await page.waitForTimeout(150);
    const now = await middle();
    still = String(now) === String(at) ? still + 1 : 0;
    at = now;
  }
  await page.mouse.click(at[0], at[1]);
}
/** Where a word of the text lies on the screen. @param {import("playwright").Page} page @param {string} word */
async function wordBox(page, word) {
  const box = await page.evaluate((w) => {
    const walk = document.createTreeWalker(/** @type {Node} */ (document.querySelector("#editor .cm-content")), NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const at = /** @type {Text} */ (walk.currentNode).data.indexOf(w);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walk.currentNode, at);
      range.setEnd(walk.currentNode, at + w.length);
      const r = range.getBoundingClientRect();
      return { left: r.left, right: r.right, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  }, word);
  if (!box) throw new Error(`${word} is not on the screen`);
  return box;
}
/** Puts the caret into a word of the text. @param {import("playwright").Page} page @param {string} word */
async function caretIn(page, word) {
  const { x, y } = await wordBox(page, word);
  await page.mouse.click(x, y);
}

test("a click in the image shows the entry of the smallest region and marks its passage, and the same spot again the next larger one", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page, errors } = app;
  try {
    await clickRegion(page, "z_beetle");
    await sheetHas(page, "A beetle on a leaf.");
    assert.equal(await marked(page), "beetle sits");
    await chosenAre(page, ["z_beetle"]);
    await clickRegion(page, "z_beetle");
    await sheetHas(page, "A rose in full bloom before a wall of 'red' bricks. Its leaves are green.");
    assert.equal(await marked(page), "The rose stands by the wall");
    await sheetHas(page, "“The rose stands by the wall”\np. 1, line 1");
    // The caret did not move, so the document is as it was opened and nothing is to be saved.
    await clickRegion(page, "z_beetle");
    await sheetHas(page, "A beetle on a leaf.");
    assert.doesNotMatch(await page.locator("#save-state").innerText(), /unsaved/i);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("the list of the page leads to every image by keyboard, says what is not described, and shows a repeated figure with the texts of the one it repeats", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page } = app;
  try {
    const list = await sheetText(page);
    assert.match(list, /Plants\s+The rose & its wall\s+A beetle\s+Plant without a title\s+Not described yet\s+Marks in the margin\s+A pointing hand\s+Also here:\s+2/);
    await page.focus('#image-sheet [data-focus="z_mark_2"]');
    await page.keyboard.press("Enter");
    await sheetHas(page, "This image repeats another one");
    await sheetHas(page, "A pointing hand");
    await chosenAre(page, ["z_mark_2"]);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "image-sheet-heading");
    assert.equal(await marked(page), "");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Show that one");
    await page.keyboard.press("Enter");
    await chosenAre(page, ["z_mark_1"]);
    // Escape leads back to the list, to the image left.
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.focus), "z_mark_1");
    await chosenAre(page, []);
    await page.click('#image-sheet [data-focus="z_new"]');
    await sheetHas(page, "This image has no entry yet.");
  } finally {
    await app.close();
  }
});

test("the caret names the images of its passage, also one of another page, and a chosen image keeps its page while the text moves", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page } = app;
  try {
    await caretIn(page, "stands");
    await sheetHas(page, "At this passage");
    assert.equal(await page.locator("#image-sheet .image-here .image-item").innerText(), "The rose & its wall\nPlant");
    // The passage of the pear tree begins on the page before its image; its last word is nowhere.
    await caretIn(page, "The");
    await page.locator("#editor .cm-content").press("Control+End");
    await page.waitForFunction(() => /2/.test(document.getElementById("page-label")?.textContent ?? "") || /** @type {HTMLInputElement} */ (document.getElementById("page-input"))?.value === "2");
    await page.click('#image-sheet [data-focus="z_tree"]');
    await sheetHas(page, "The last word is not in this text: w99");
    assert.equal(await marked(page), "The");
    await caretIn(page, "beetle");
    await sheetHas(page, "At this passage");
    // The image stays while a region is chosen.
    await chosenAre(page, ["z_tree"]);
    await page.click('#image-sheet .image-here [data-focus="z_beetle"]');
    await sheetHas(page, "A beetle on a leaf.");
    await chosenAre(page, ["z_beetle"]);
    // Turning the page by hand leaves the choice.
    await page.click("#page-next");
    await sheetHas(page, "The pear tree");
    await chosenAre(page, []);
    await page.click('#image-sheet [data-focus="z_barrel"]');
    await sheetHas(page, "The passage is in another document: Garden notebook, part 2");
  } finally {
    await app.close();
  }
});

/** Marks the text from one word to another as a person does with the mouse. @param {import("playwright").Page} page @param {string} first @param {string} last */
async function mark(page, first, last) {
  const from = await wordBox(page, first);
  const to = await wordBox(page, last);
  await page.mouse.move(from.left + 1, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.move(to.right - 1, to.y, { steps: 2 });
  await page.mouse.up();
}
/** The text of the attached document as the editor holds it. @param {import("playwright").Page} page */
const attachedText = (page) =>
  page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const { attachedOf, companionText } = await import("./core/js/companions.js");
    const state = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))))?.state;
    return companionText(/** @type {any} */ (attachedOf(state)));
  });
const FILE = await readFile(join(DRAWINGS, "data", "drawings.xml"), "utf8");
const button = (/** @type {import("playwright").Page} */ page, /** @type {string} */ name) => page.locator("#image-sheet").getByRole("button", { name, exact: true });

test("marked words are linked with the chosen image, a missing end is set, and each step is undone in the one history", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page, errors } = app;
  try {
    await page.click('#image-sheet [data-focus="z_mark_1"]');
    await button(page, "Link the marked words").click();
    await sheetHas(page, "First mark in the text the words this image belongs to.");
    assert.equal(await attachedText(page), FILE);
    await mark(page, "stands", "wall");
    await button(page, "Link the marked words").click();
    await sheetHas(page, "“stands by the wall”");
    assert.equal(await marked(page), "stands by the wall");
    const linked = FILE.replace('<note type="relation"/>', '<note type="relation" n="#from(w3) #to(w6)"/>');
    assert.equal(await attachedText(page), linked);
    // The document itself did not change, and the repeated figure shows the passage of the other one.
    await button(page, "Remove the link").click();
    await sheetHas(page, "The link is removed.");
    await button(page, "Belongs to no passage").click();
    await sheetHas(page, "Examined: this image belongs to no passage.");
    assert.match(await attachedText(page), /Examined, no relation to the text\./);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
    assert.equal(await attachedText(page), FILE);
    await page.waitForFunction(() => !/unsaved/i.test(document.getElementById("save-state")?.textContent ?? ""));

    // The last word of the pear tree is nowhere; the word of the caret takes its place.
    await page.click("#page-next");
    await page.click('#image-sheet [data-focus="z_tree"]');
    await caretIn(page, "beetle");
    await button(page, "Set the last word").click();
    await sheetHas(page, "The last word stands before the first one.");
    assert.equal(await attachedText(page), FILE);
    await caretIn(page, "leans");
    await button(page, "Set the last word").click();
    await sheetHas(page, "The passage is linked.");
    assert.equal(await attachedText(page), FILE.replace("#to(w99)", "#to(w15)"));
    // The divider of the page lies in the passage as well.
    assert.equal(await marked(page), "The old p. pear tree leans");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("titles, descriptions and values are written into the entry as each field is left, an open text survives an undo, and a region without an entry gets one", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page, errors } = app;
  try {
    const field = (/** @type {string} */ name) => page.locator("#image-sheet").getByLabel(name, { exact: true });
    await page.click('#image-sheet [data-focus="z_rose"]');
    assert.equal(await field("Description in German").getAttribute("lang"), "de");
    await field("Description").fill("A rose in full bloom before a wall of 'red' bricks. Its leaves are dark.");
    await page.keyboard.press("Tab");
    const dark = FILE.replace("leaves are green.", "leaves are dark.");
    assert.equal(await attachedText(page), dark);
    assert.equal(await page.evaluate(() => /** @type {any} */ (document.activeElement).labels[0].textContent), "Description in German", "the focus moves on");
    await page.keyboard.type("Eine Rose.");
    // The undo takes back the typing first and then the step before it.
    await page.keyboard.press("Control+z");
    assert.equal(await attachedText(page), dark);
    await field("Description in German").fill("");
    await page.keyboard.press("Control+z");
    assert.equal(await attachedText(page), FILE);
    await sheetHas(page, "Its leaves are green.");
    await field("Drawn with").selectOption("Red chalk");
    assert.equal(await attachedText(page), FILE.replace('function="ink"', 'function="chalk"'));
    await field("Drawn with").selectOption("Ink");
    // What is typed is written also where the next image is chosen in the image itself, which leaves the focus alone.
    await field("Title").fill("The rose");
    await clickRegion(page, "z_mark_1");
    await sheetHas(page, "A pointing hand");
    const rose = FILE.replace("The rose &amp; its wall", "The rose");
    assert.equal(await attachedText(page), rose);
    await field("Hand").check();
    await field("Letter").check();
    await field("Hand").uncheck();
    assert.equal(await attachedText(page), rose.replace("<head>A pointing hand</head>", "<head>A pointing hand</head>\n        <objectType>letter</objectType>"));

    // The markup of a description is left alone and said.
    await page.click("#page-next");
    await page.click('#image-sheet [data-focus="z_tree"]');
    await sheetHas(page, "A leaning tree.\n\nThis can only be changed in the file itself.");
    await page.click("#page-prev");
    await page.click('#image-sheet [data-focus="z_new"]');
    await button(page, "Add an entry").click();
    await page.waitForFunction(() => /** @type {any} */ (document.activeElement)?.labels?.[0]?.textContent === "Title");
    await page.keyboard.type("A sunflower");
    await page.keyboard.press("Enter");
    assert.match(await attachedText(page), /<\/object>\n {6}<object corresp="#z_new" xml:id="plant_05">\n {8}<head>A sunflower<\/head>\n[\s\S]*?<ref type="page">1<\/ref>\n {6}<\/object>\n {6}<object corresp="#z_tree"/);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("a save writes the attached file alone where only it changed, into the opened folder, and it stays open with its edits when another document opens", { timeout: 60000 }, async () => {
  const files = await filesOf(join(DRAWINGS, "data"));
  files["index.json"] = Buffer.from(Buffer.from(files["index.json"], "base64").toString().replaceAll("data/", "")).toString("base64");
  const app = await openEditor(browser, server.origin, { expected: [], prepare: (context) => folderPicker(context, files) });
  const { page } = app;
  try {
    await page.click("#start-docs");
    await page.click("#docs-folder");
    // The entries of the folder stand before those of the site with the same titles, once it is read.
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 4);
    await page.locator("#docs-list .doc-item", { hasText: "part 1" }).first().click();
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("garden-1.xml"));
    await page.click("#view-text");
    await page.click("#image-sheet-button");
    await page.waitForSelector("#image-sheet .image-item");
    // The folder gives no images of the pages, and the entry named at the caret opens all the same.
    await page.click('#image-sheet [data-focus="z_rose"]');
    await sheetHas(page, "The image is not shown here.");
    await button(page, "Remove the link").click();
    const edited = FILE.replace("#from(w1) #to(w6)", "#from() #to()");
    assert.equal(await attachedText(page), edited);
    // Another document takes the place of the first, and the edit of the attached file stays.
    await page.click("#docs-button");
    await page.locator("#docs-list .doc-item", { hasText: "part 2" }).first().click();
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("garden-2.xml"));
    assert.equal(await attachedText(page), edited);
    await save(page, /Saved to/, { state: false });
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__folderWrites), { "drawings.xml": edited });
  } finally {
    await app.close();
  }
});

test("the attached file dropped together with a document opens beside it, keeps its bytes, and dropped again leaves work not yet saved alone, which is said below the text", { timeout: 60000 }, async () => {
  const files = await filesOf(join(DRAWINGS, "data"));
  const app = await openEditor(browser, server.origin, { expected: [] });
  const { page } = app;
  const drop = (/** @type {string[]} */ names) =>
    page.evaluate(
      (all) => {
        const transfer = new DataTransfer();
        for (const [name, data] of all) transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name));
        window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      },
      names.map((n) => [n, files[n]]),
    );
  try {
    await drop(["drawings.xml", "garden-1.xml"]);
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("garden-1.xml"));
    await page.click("#view-text");
    await page.click("#image-sheet-button");
    // The site gives no image of a dropped document, so the sheet offers the entry of the passage at the caret.
    await page.waitForSelector('#image-sheet [data-focus="z_rose"]');
    assert.equal(await attachedText(page), FILE);
    await page.click('#image-sheet [data-focus="z_rose"]');
    await button(page, "Remove the link").click();
    const edited = FILE.replace("#from(w1) #to(w6)", "#from() #to()");
    assert.equal(await attachedText(page), edited);
    await page.locator("#image-sheet").getByRole("button", { name: "Close" }).click();
    await drop(["garden-2.xml", "drawings.xml"]);
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("garden-2.xml"));
    // The notice stands above what the checks find in the opened document.
    await page.waitForFunction(() => /drawings\.xml holds new entries that are not saved yet/.test(document.getElementById("xml-status")?.textContent ?? ""));
    await page.waitForTimeout(2000);
    assert.match(String(await page.locator("#xml-status").textContent()), /drawings\.xml holds new entries that are not saved yet/);
    assert.equal(await attachedText(page), edited);
  } finally {
    await app.close();
  }
});

test("the file keeps its edits after a save under another name, and the file of a folder opened later takes its place without the undo steps of the earlier one", { timeout: 60000 }, async () => {
  const files = await filesOf(join(DRAWINGS, "data"));
  const ofFolder = FILE.replace("The rose &amp; its wall", "The rose as the folder has it");
  files["drawings.xml"] = Buffer.from(ofFolder).toString("base64");
  const app = await openSheet({ name: "drawings-new.xml", prepare: (/** @type {import("playwright").BrowserContext} */ context) => folderPicker(context, files) });
  const { page, errors } = app;
  try {
    const title = page.locator("#image-sheet").getByLabel("Title", { exact: true });
    const rose = async () => {
      if (await page.locator("#image-sheet").isHidden()) await page.click("#image-sheet-button");
      await page.click('#image-sheet [data-focus="z_rose"]');
    };
    await rose();
    await title.fill("Rose");
    await page.keyboard.press("Tab");
    const edited = FILE.replace("The rose &amp; its wall", "Rose");
    await save(page, /drawings-new\.xml/, { state: false });
    assert.equal(String((await app.writes()).at(-1)), edited);
    // The sheet looks for its file by the name of the edition, whatever the save called it.
    await page.click("#image-sheet-button");
    await page.click("#image-sheet-button");
    await page.waitForTimeout(300);
    assert.equal(await attachedText(page), edited);

    // With the sheet closed the folder still gives its file.
    await page.click("#image-sheet-button");
    await page.click("#docs-button");
    await page.click("#docs-folder");
    for (const end = Date.now() + 5000; Date.now() < end && (await attachedText(page)) !== ofFolder; ) await page.waitForTimeout(50);
    assert.equal(await attachedText(page), ofFolder);
    await page.keyboard.press("Escape");
    await rose();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
    assert.equal(await attachedText(page), ofFolder);
    await title.fill("Rosa");
    await page.keyboard.press("Tab");
    await save(page, /Saved to drawings\.xml/, { state: false });
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__folderWrites), { "drawings.xml": ofFolder.replace("The rose as the folder has it", "Rosa") });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("work in the attached file is not replaced by a second reading of the same folder that was under way (slot folder.open)", { timeout: 60000 }, async () => {
  const files = await filesOf(join(DRAWINGS, "data"));
  const edition = await readFile(join(DRAWINGS, "edition", "edition.js"), "utf8");
  const slot = /folder: \{[^}]*\}/;
  // The first reading brings an edit in at once.
  const own = `folder: { open: async (work) => {
    globalThis.__work = work;
    work.onData = (name, text) => name === "drawings.xml" && !globalThis.__edited && queueMicrotask(() => work.setData(name, (globalThis.__edited = text.replace("The rose &amp; its wall", "Rose"))));
    return showDirectoryPicker();
  } }`;
  const body = slot.test(edition) ? edition.replace(slot, own) : edition.replace(/export default \{/, `export default {\n  ${own},`);
  assert.notEqual(body, edition);
  const app = await openEditor(browser, server.origin, {
    expected: [],
    prepare: async (context) => {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body }));
      await folderPicker(context, files);
      await context.addInitScript(() => localStorage.setItem(Object.keys(localStorage).find((k) => k.endsWith("images")) ?? "teicrafter-images", "open"));
    },
  });
  const { page } = app;
  try {
    const name = Object.keys(files).find((f) => f.endsWith(".xml") && f !== "drawings.xml");
    await page.waitForFunction(() => "__work" in window);
    await page.evaluate(async (name) => {
      const work = /** @type {any} */ (window).__work;
      await work.open(name);
      await Promise.all([work.readAttached(), work.readAttached()]);
    }, name);
    await page.waitForFunction(() => "__edited" in window);
    await page.waitForTimeout(500);
    assert.equal(await attachedText(page), await page.evaluate(() => /** @type {any} */ (window).__edited));
  } finally {
    await app.close();
  }
});

test("a text that cannot be written stays in its field with the reason, and one still being typed is saved with its space and asked for before the page closes", { timeout: 60000 }, async () => {
  const app = await openSheet();
  const { page, errors } = app;
  try {
    const title = page.locator("#image-sheet").getByLabel("Title", { exact: true });
    await page.click('#image-sheet [data-focus="z_rose"]');
    await title.evaluate((el) => {
      /** @type {HTMLInputElement} */ (el).value = "Rose\u0001";
      /** @type {HTMLElement} */ (el).focus();
    });
    await clickRegion(page, "z_mark_1");
    await sheetHas(page, "U+0001");
    assert.equal(await title.inputValue(), "Rose\u0001");
    await chosenAre(page, ["z_rose"]);
    assert.equal(await attachedText(page), FILE);

    await title.fill("The rose and ");
    const asked = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    assert.equal(await asked(), true);
    assert.equal(await attachedText(page), FILE.replace("The rose &amp; its wall", "The rose and"));
    await page.keyboard.type("more");
    assert.equal(await title.inputValue(), "The rose and more");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test("the attached file with unsaved work, also one still typed, opens as no document, and once saved its text of the disk comes back beside the next document", { timeout: 60000 }, async () => {
  const files = await filesOf(join(DRAWINGS, "data"));
  files["index.json"] = Buffer.from(Buffer.from(files["index.json"], "base64").toString().replaceAll("data/", "")).toString("base64");
  const app = await openEditor(browser, server.origin, { expected: [], prepare: (context) => folderPicker(context, files) });
  const { page, errors } = app;
  const openPart = async (/** @type {string} */ part) => {
    await page.locator("#docs-list .doc-item", { hasText: `part ${part}` }).first().click();
    await page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(`garden-${n}.xml`), part);
  };
  const dropDrawings = () =>
    page.evaluate((text) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([text], "drawings.xml", { type: "text/xml" }));
      for (const type of ["dragenter", "dragover", "drop"]) document.getElementById("editor")?.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, FILE);
  const titled = (/** @type {string} */ title) => FILE.replace("The rose &amp; its wall", title);
  try {
    await page.click("#start-docs");
    await page.click("#docs-folder");
    await page.waitForFunction(() => document.querySelectorAll("#docs-list .doc-item").length === 4);
    await openPart("1");
    await page.click("#view-text");
    await page.click("#image-sheet-button");
    await page.click('#image-sheet [data-focus="z_rose"]');
    // Typed and not left: a drop moves no focus.
    await page.locator("#image-sheet").getByLabel("Title", { exact: true }).fill("Rose");
    await dropDrawings();
    await page.waitForFunction(() => /Not opened: drawings\.xml is already open beside the text/.test(document.getElementById("xml-status")?.textContent ?? ""));
    assert.match(String(await page.locator("#doc-meta").textContent()), /^garden-1\.xml/);
    assert.equal(await attachedText(page), titled("Rose"));

    await save(page, /Saved to/, { state: false });
    await dropDrawings();
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("drawings.xml"));
    await sheetHas(page, "drawings.xml is open as a document.");
    // What is saved of the document meanwhile is what the sheet shows next, not the copy it held before.
    await page.evaluate(async (text) => {
      const w = await (await (await /** @type {any} */ (window).showDirectoryPicker()).getFileHandle("drawings.xml")).createWritable();
      await w.write(text);
      await w.close();
    }, titled("Rosa"));
    await page.click("#docs-button");
    await openPart("2");
    // The sheet reads its file again, and until then holds none.
    const now = () => attachedText(page).catch(() => "");
    for (const end = Date.now() + 5000; Date.now() < end && !(await now()); ) await page.waitForTimeout(50);
    assert.equal(await now(), titled("Rosa"));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

for (const [font, wide] of FONTS) test(`at 1366 and 1280 px the image bar stays one row with the switch of the column and the page field, and the open sheet leaves the text, its bar and the word line as they were, with ${font}`, { timeout: 60000 }, async () => {
  const more = `
  pageNavigation: { label: "Page" },
  registers: { people: { label: "Register", explain: "Names", file: "data/none.json", local: "none.json", fields: { id: "id", name: "name" }, panel: true } },
  attached: {`;
  for (const width of [1366, 1280]) {
    const app = await openEditor(browser, server.origin, {
      path: "/?doc=data/garden-1.xml",
      expected: [],
      device: { viewport: { width, height: 768 } },
      prepare: (context) =>
        context.route("**/edition/edition.js", async (route) => {
          const response = await route.fetch();
          await route.fulfill({ response, body: (await response.text()).replace('words: { element: "w" }', 'words: { element: "w", field: { attribute: "norm", label: "Spelling" } }').replace("\n  attached: {", more) });
        }),
    });
    const { page } = app;
    try {
      if (wide) await page.addStyleTag({ content: WIDE_FONT });
      await page.waitForSelector("#viewer polygon[data-region]");
      await page.click("#view-text");
      await page.locator(".cm-line", { hasText: "stands" }).first().click();
      await page.waitForSelector("#word-line:not([hidden])");
      assert.ok((await page.isVisible("#column-register")) && (await page.isVisible("#page-input")));
      const boxes = () =>
        page.evaluate(() =>
          Object.fromEntries(
            [".pane-text > .toolbar", "#editor", "#word-line", ".facs-bar"].map((s) => {
              const { x, y, width, height } = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
              return [s, [x, y, width, height].map(Math.round)];
            }),
          ),
        );
      const before = await boxes();
      assert.ok(before[".facs-bar"][3] < 50 && before["#word-line"][3] > 24, `${width}: ${JSON.stringify(before)}`);
      await page.click("#image-sheet-button");
      await page.waitForSelector("#image-sheet .image-item");
      assert.deepEqual(await boxes(), before, `${width} px`);
      // Image and sheet stand side by side below the bar, and nothing is pushed off the screen.
      const [image, sheet] = [await page.locator("#viewer").boundingBox(), await page.locator("#image-sheet").boundingBox()];
      assert.ok(image && sheet && image.width > 250 && image.x + image.width <= sheet.x && sheet.x + sheet.width <= width && sheet.width >= 256, JSON.stringify({ image, sheet }));
      assert.equal(await page.locator(".facs-bar").evaluate((b) => b.scrollWidth - b.clientWidth), 0);
      // Without the image the sheet stays beside the text.
      await page.click("#view-button");
      await page.click("#facs-hide");
      assert.ok((await page.isVisible("#image-sheet")) && !(await page.isVisible("#viewer")) && !(await page.isVisible(".facs-bar")));
    } finally {
      await app.close();
    }
  }
});

test("a file that cannot be read is refused with its line, and an edition without the slot offers no sheet", { timeout: 60000 }, async () => {
  const broken = (await readFile(join(DRAWINGS, "data", "drawings.xml"), "utf8")).replace("</standOff>", "");
  const app = await openEditor(browser, server.origin, { path: "/?doc=data/garden-1.xml", expected: [], prepare: (context) => context.route("**/drawings.xml", (route) => route.fulfill({ contentType: "application/xml", body: broken })) });
  try {
    await app.page.waitForSelector("#viewer polygon[data-region]");
    await app.page.click("#image-sheet-button");
    await sheetHas(app.page, "drawings.xml was not opened: Line ");
  } finally {
    await app.close();
  }
  const other = await startServer(IMAGES);
  const plain = await openEditor(browser, other.origin, { expected: [] });
  try {
    assert.equal(await plain.page.locator("#image-sheet-button, #image-sheet, [data-pick]").count(), 0);
  } finally {
    await plain.close();
    await other.close();
  }
});

test("TC-SAV-06 the first save of the file of the regions says before the dialog that the site has a newer one", { timeout: 60000 }, async () => {
  const newer = Buffer.from(FILE.replace("A pointing hand", "A pointing hand, corrected"));
  const app = await openSheet({ bytes: newer, name: "drawings.xml" });
  const { page } = app;
  try {
    await page.click('#image-sheet [data-focus="z_rose"]');
    await page.locator("#image-sheet").getByLabel("Title", { exact: true }).fill("The rose");
    await page.keyboard.press("Tab");
    await page.route("**/data/drawings.xml", (route) => route.fulfill({ body: newer }));
    await page.click("#tei-save");
    await page.waitForFunction(() => /** @type {any} */ (document.getElementById("ask-dialog")).open || /^Saved/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__disk.bytes.length), newer.length, "the dialog emptied the newer file without a question");
    assert.match(await page.innerText("#ask-dialog"), /drawings\.xml has changed since the editor opened it/);
    // The sheet reads the file under this name alone, so another folder is asked for and the name stays.
    assert.match(await page.innerText("#ask-dialog"), /Choose another folder there and keep the name/);
    await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      const pick = w.showSaveFilePicker;
      w.showSaveFilePicker = (/** @type {any} */ options) => ((w.__proposed = options.suggestedName), pick());
    });
    await page.click("#ask-actions button[value='choose']");
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__proposed), "drawings.xml");
  } finally {
    await app.close();
  }
});
