// What a gesture of the person reaches: the sign around exactly selected
// content, a plain click in a letter part, a triple click, a selection by
// keyboard with its white space, the dialogs of a low window, the text file
// for a new document, and the way F8 takes from view to view.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openEditor, openLetter, startServer, status } from "./harness.mjs";
import { ORIGINAL, caretAt, editorText, lf, selectText, selection } from "./scenario.mjs";

const LETTER = lf(ORIGINAL);
const DATELINE = /<p>\n(\s*<lb\/>)(Hotel Westminster\s+)Nizza(, den 4\.Januar 1935\.)\n\s*<\/p>/;
/** The letter with its date line as a part that holds a mark. */
const PARTED = LETTER.replace(DATELINE, '<opener><dateline>\n$1$2<placeName ref="http://d-nb.info/gnd/4075416-9">Nizza</placeName>$3\n      </dateline></opener>');

/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** The letter in one of the two views. @param {"text" | "xml"} [view] @param {string} [text] @param {any} [more] */
async function letter(view = "text", text = LETTER, more = {}) {
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(text, "utf8"), ...more });
  await app.page.click(`#view-${view}`);
  await app.page.waitForFunction((v) => document.getElementById("workspace")?.dataset.view === v, view);
  await app.page.waitForFunction(() => /^\d/.test(document.getElementById("work-label")?.textContent ?? ""));
  return app;
}

/** Clicks into the drawn text of a source passage, `offset` characters after its start. @param {import("playwright").Page} page @param {string} needle @param {number} offset @param {number} [count] */
async function clickAt(page, needle, offset, count = 1) {
  const point = await page.evaluate(
    async ([n, o]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
      const pos = view.state.doc.toString().indexOf(/** @type {string} */ (n)) + /** @type {number} */ (o);
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const at = view.coordsAtPos(pos, 1);
      return { x: at.left + 2, y: (at.top + at.bottom) / 2 };
    },
    /** @type {[string, number]} */ ([needle, offset]),
  );
  await page.mouse.click(point.x, point.y, { clickCount: count });
  // The menu opens in a task after the pointer is let go.
  await page.waitForTimeout(150);
}

/** @param {import("playwright").Page} page @param {string} label */
const choose = (page, label) => page.locator("#actions-items button", { hasText: label }).first().click();
/** Waits until the text is no longer the given one and returns it. @param {import("playwright").Page} page @param {string} was */
async function changed(page, was) {
  for (let i = 0; i < 100 && (await editorText(page)) === was; i++) await page.waitForTimeout(50);
  return editorText(page);
}

test("TC-EDT-02 the action of a sign takes the whole sign where exactly its content is selected, in both views", async () => {
  for (const view of /** @type {const} */ (["text", "xml"])) {
    const app = await letter(view);
    try {
      const { page } = app;
      for (const [needle, offset, length, label, from, to] of /** @type {[string, number, number, string, string, string][]} */ ([
        ["gleichwertig[?]", 0, 12, "Unsicher", "gleichwertig[?]", "<unclear>gleichwertig</unclear>"],
        ["~~amb~~", 2, 3, "Streichung", "~~amb~~", "<del>amb</del>"],
        ["{sende ich selbst}", 1, 16, "Ergänzung", "{sende ich selbst}", "<add>sende ich selbst</add>"],
      ])) {
        const was = await editorText(page);
        // The pointer is what an editor uses for one word; the longer passage is selected as such.
        if (view === "text" && !needle.includes(" ")) await clickAt(page, needle, offset + 1, 2);
        else {
          await selectText(page, needle, offset, length);
          await page.keyboard.press("Control+.");
        }
        await choose(page, label);
        assert.equal(await changed(page, was), was.replace(from, to), `${label} in the ${view} view`);
      }
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("TC-EDT-02 the sign around a struck reading is taken where its drawn text is selected, and a part of a sign or another action stays inside it", async () => {
  const app = await letter();
  try {
    const { page } = app;
    /** @param {string} needle @param {number} offset @param {number} length @param {string} label */
    const mark = async (needle, offset, length, label) => {
      const was = await editorText(page);
      await selectText(page, needle, offset, length);
      await page.keyboard.press("Control+.");
      await choose(page, label);
      const now = await changed(page, was);
      await page.keyboard.press("Control+z");
      assert.equal(await editorText(page), was);
      return now;
    };
    assert.equal(await mark("H~~amb~~[?]", 0, 6, "Unsicher"), LETTER.replace("H~~amb~~[?]", "<unclear>H~~amb~~</unclear>"));
    assert.equal(await mark("gleichwertig[?]", 0, 6, "Unsicher"), LETTER.replace("gleichwertig[?]", "<unclear>gleich</unclear>wertig[?]"));
    assert.equal(await mark("gleichwertig[?]", 0, 12, "Streichung"), LETTER.replace("gleichwertig[?]", "<del>gleichwertig</del>[?]"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 another action on a word with a struck part takes the hidden marks of the sign along instead of cutting it", async () => {
  const app = await letter("text");
  try {
    const { page } = app;
    const was = await editorText(page);
    // From the H to the b, as the view draws the word: behind the b only hidden marks follow.
    await selectText(page, "H~~amb~~[?]", 0, 6);
    await page.keyboard.press("Control+.");
    await choose(page, "Organisation");
    await page.waitForSelector("#mark-dialog[open]");
    await page.locator("#mark-dialog button", { hasText: "Ohne Verknüpfung" }).click();
    assert.match(await changed(page, was), /<orgName>H~~amb~~<\/orgName>\[\?\]/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 the hidden marks of a sign are taken along also where its action is switched off", async () => {
  const prepare = (/** @type {import("playwright").BrowserContext} */ c) =>
    c.route("**/edition/actions.json", async (route) => {
      const json = await (await route.fetch()).json();
      for (const a of json.actions) if (["del", "unclear"].includes(a.id)) a.enabled = false;
      await route.fulfill({ json });
    });
  const app = await letter("text", LETTER, { prepare });
  try {
    const { page } = app;
    const was = await editorText(page);
    await selectText(page, "H~~amb~~[?]", 0, 6);
    await page.keyboard.press("Control+.");
    await choose(page, "Organisation");
    await page.waitForSelector("#mark-dialog[open]");
    await page.locator("#mark-dialog button", { hasText: "Ohne Verknüpfung" }).click();
    assert.match(await changed(page, was), /<orgName>H~~amb~~<\/orgName>\[\?\]/);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 where two signs cross, none is cut: the words of a deletion whose last one is uncertain stay in it, and a selection reaching out of it takes both", async () => {
  const text = LETTER.replace("gleichwertig[?]", "am ~~3. Mai~~[?]");
  const app = await letter("text", text);
  try {
    const { page } = app;
    for (const [offset, length, label, expected] of /** @type {[number, number, string, string][]} */ ([
      [5, 6, "Streichung", "am <del>3. Mai</del>[?]"],
      [5, 6, "Ergänzung", "am ~~<add>3. Mai</add>~~[?]"],
      [0, 7, "Ergänzung", "<add>am ~~3. Mai~~[?]</add>"],
    ])) {
      await selectText(page, "am ~~3. Mai~~[?]", offset, length);
      await page.keyboard.press("Control+.");
      await choose(page, label);
      assert.equal(await changed(page, text), text.replace("am ~~3. Mai~~[?]", expected), `${label} ${offset}`);
      await page.keyboard.press("Control+z");
      assert.equal(await editorText(page), text);
    }
  } finally {
    await app.close();
  }
});

test("TC-VAL-06 F8 passes two spots with an end tag between them and reaches the one behind", async () => {
  const text = LETTER.replace("gleichwertig[?]", "<hi>gleichwertig[?]</hi>~~und~~ {sonst}");
  const app = await letter("text", text);
  try {
    const { page } = app;
    await caretAt(page, "gleichwertig[?]");
    const seen = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("F8");
      const { from, to } = await selection(page);
      seen.push(text.slice(from, to));
    }
    assert.deepEqual(seen, ["gleichwertig[?]", "~~und~~", "{sonst}"]);
  } finally {
    await app.close();
  }
});

test("TC-EDT-13 a plain click in a letter part opens the card of a mark and no menu, and Ctrl+. restores the paragraph from the caret", async () => {
  const app = await letter("text", PARTED);
  try {
    const { page } = app;
    await clickAt(page, "Hotel Westminster", 3);
    assert.equal(await page.isVisible("#actions"), false, "a click beside the mark opened the menu");
    await clickAt(page, ">Nizza<", 3);
    assert.equal(await page.isVisible("#actions"), false, "a click on the mark opened the menu");
    await page.waitForSelector("#mark-card:not([hidden])");
    await page.keyboard.press("Escape");
    // A word selected by pointer opens the menu, and Escape in the text closes it.
    await clickAt(page, "Hotel Westminster", 8, 2);
    assert.ok(await page.isVisible("#actions"));
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#actions"), false, "Escape left the menu open");
    await caretAt(page, "Hotel Westminster", 3);
    await page.keyboard.press("Control+.");
    assert.ok(await page.isVisible("#actions-items [data-restore]"));
    assert.equal(await editorText(page), PARTED);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a triple click takes the text of its paragraph, with its actions and parts, and a selection that reaches into the next text stays", async () => {
  const app = await letter();
  try {
    const { page } = app;
    for (const layout of ["flow", "lines"]) {
      await page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(id)).click(), `layout-${layout}`);
      await page.waitForSelector(`#layout-${layout}[aria-pressed="true"]`, { state: "attached" });
      await clickAt(page, "Liebe Frau Meingast!", 7, 3);
      const { from, to } = await selection(page);
      assert.equal(LETTER.slice(from, to).trim(), "<lb/>Liebe Frau Meingast!", layout);
      assert.ok(await page.isVisible("#actions"), `no menu in ${layout}`);
      assert.equal(await page.locator("#actions-items button[data-action='salutation']").isVisible(), true, `the salutation is not offered in ${layout}`);
      assert.equal(await page.locator("#actions-items button", { hasText: "Unsicher" }).isEnabled(), true);
      assert.equal(await status(page), "");
      await page.keyboard.press("Escape");
    }
    // By keyboard the selection grows over the border of the paragraph and is taken back only when the menu is asked for.
    await selectText(page, "Meingast!", 0, "Meingast!".length);
    await page.keyboard.press("Shift+ArrowRight");
    const beyond = await selection(page);
    assert.ok(LETTER.slice(beyond.from, beyond.to).includes("<p>"), "the test needs a selection that ends in the next paragraph");
    await page.keyboard.press("Control+.");
    assert.equal(LETTER.slice(...Object.values(await selection(page))), "Meingast!");
    await page.keyboard.press("Escape");
    // Text of the next paragraph is a passage over a border, which stays selected and is refused.
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")));
      const text = view.state.doc.toString();
      view.dispatch({ selection: { anchor: text.indexOf("Meingast!"), head: text.indexOf("Ein Exemplar") + 3 } });
      view.focus();
    });
    const across = await selection(page);
    await page.keyboard.press("Control+.");
    assert.deepEqual(await selection(page), across);
    assert.match(await status(page), /enthält anderes Markup/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a triple click takes the text of a paragraph whose tags stand on its line", async () => {
  const text = LETTER.replace(/<p>\s*<lb\/>(Liebe Frau Meingast!)\s*<\/p>/, "<p>$1</p>");
  const app = await letter("text", text);
  try {
    const { page } = app;
    await clickAt(page, "Liebe Frau Meingast!", 7, 3);
    const { from, to } = await selection(page);
    assert.equal(text.slice(from, to), "Liebe Frau Meingast!");
    await choose(page, "Unsicher");
    assert.equal(await changed(page, text), text.replace("Liebe Frau Meingast!", "<unclear>Liebe Frau Meingast!</unclear>"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 white space at the edges of a selection stays outside the mark, also where a dialog writes it", async () => {
  for (const view of /** @type {const} */ (["text", "xml"])) {
    const app = await letter(view);
    try {
      const { page } = app;
      await selectText(page, " Reichner hat", 0, " Reichner ".length);
      await page.keyboard.press("Control+.");
      await choose(page, "Unsicher");
      const direct = await changed(page, LETTER);
      assert.equal(direct, LETTER.replace(" Reichner hat", " <unclear>Reichner</unclear> hat"), view);
      await page.keyboard.press("Control+z");
      await selectText(page, " Reichner hat", 0, " Reichner ".length);
      await page.keyboard.press("Control+.");
      await choose(page, "Person");
      await page.waitForSelector("#mark-dialog[open]");
      await page.click("#mark-unlinked");
      assert.equal(await changed(page, LETTER), LETTER.replace(" Reichner hat", " <persName>Reichner</persName> hat"), view);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("TC-NFR-05 the buttons of the annotation dialog stay in view in a low window while its fields scroll", async () => {
  const app = await letter();
  try {
    const { page } = app;
    await page.setViewportSize({ width: 1120, height: 630 });
    await selectText(page, "Reichner");
    await page.keyboard.press("Control+.");
    await choose(page, "Person");
    await page.waitForSelector("#mark-ref-registers .result", { timeout: 20000 });
    for (const id of ["mark-cancel", "mark-apply", "mark-preview", "mark-title"]) {
      const inside = await page.evaluate((i) => {
        const box = /** @type {HTMLElement} */ (document.getElementById(i)).getBoundingClientRect();
        const dialog = /** @type {HTMLElement} */ (document.getElementById("mark-dialog")).getBoundingClientRect();
        return box.height > 0 && box.top >= dialog.top && box.bottom <= dialog.bottom && box.bottom <= innerHeight;
      }, id);
      assert.ok(inside, `#${id} lies outside the dialog`);
    }
    // The field of the identifier is reached by scrolling, and the row of buttons stays.
    await page.locator("#mark-ref").scrollIntoViewIfNeeded();
    await page.fill("#mark-ref", "SZDPER.2188");
    await page.click("#mark-apply");
    assert.match(await changed(page, LETTER), /<persName ref="[^"]+">Reichner<\/persName>/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

const TEXT_FILE = { name: "abschrift.txt", mimeType: "text/plain", buffer: Buffer.from("Liebe Frau A,\nzweite Zeile\n\nNeuer Absatz\n", "utf8") };

test("TC-NFR-03 the form of a new document takes a text file and refuses another, a cancelled choice keeps the form, and the start button names text files", async () => {
  const app = await openEditor(browser, server.origin, { expected: [], code: "E01" });
  try {
    const { page } = app;
    assert.equal(await page.locator("#start-open").innerText(), "TEI- oder Textdatei öffnen");
    await page.click("#start-new");
    await page.waitForSelector("#new-dialog[open]");
    await page.fill("#new-field-title", "Steht schon da");
    const choose = async () => {
      const chooser = page.waitForEvent("filechooser");
      await page.click("#new-text");
      return chooser;
    };
    await choose();
    assert.equal(await page.inputValue("#new-field-title"), "Steht schon da", "a cancelled choice emptied the form");
    await (await choose()).setFiles({ ...TEXT_FILE, name: "brief.xml" });
    assert.match(await page.locator("#new-error").innerText(), /brief\.xml ist keine Textdatei/);
    assert.equal(await page.inputValue("#new-field-title"), "Steht schon da");
    await (await choose()).setFiles(TEXT_FILE);
    await page.waitForFunction(() => /abschrift\.txt/.test(document.getElementById("new-source")?.textContent ?? ""));
    assert.ok(await page.isVisible("#new-dialog"));
    assert.equal(await page.isVisible("#new-text"), false);
    assert.equal(await page.inputValue("#new-field-title"), "abschrift");
    await page.fill("#new-field-objectId", "o_szd.9999");
    await page.click("#new-create");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("abschrift.tei.xml"));
    assert.match(await app.text(), /<p>\s*<lb\/>Liebe Frau A,\s*<lb\/>zweite Zeile\s*<\/p>\s*<p>\s*<lb\/>Neuer Absatz\s*<\/p>/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-06 F8 shows a placeholder of the header in the XML view, returns to the text view for the next spot in the text and takes its note away", async () => {
  const app = await openEditor(browser, server.origin, { expected: ["https://gams.uni-graz.at/o:szd.9999/sdef:IIIF/getManifest"], code: "E01" });
  try {
    const { page } = app;
    const shown = () => page.evaluate(() => document.getElementById("workspace")?.dataset.view);
    await page.click("#start-new");
    await page.waitForSelector("#new-dialog[open]");
    await page.fill("#new-field-title", "Brief");
    await page.fill("#new-field-objectId", "o_szd.9999");
    await page.click("#new-create");
    await page.waitForFunction(() => document.getElementById("doc-meta")?.textContent?.startsWith("Brief.tei.xml"));
    await page.keyboard.type("Hallo gleich[?] und fertig");
    await page.waitForFunction(() => /^3 offene/.test(document.getElementById("work-label")?.textContent ?? ""));
    await page.click("#view-text");
    await page.waitForFunction(() => document.getElementById("workspace")?.dataset.view === "text");
    await page.locator(".cm-content").focus();
    await page.keyboard.press("Control+End");
    for (const placeholder of ["Angaben zur Veröffentlichung fehlen noch.", "Signatur fehlt noch."]) {
      await page.keyboard.press("F8");
      const { from, to } = await selection(page);
      assert.equal((await editorText(page)).slice(from, to), placeholder);
      assert.equal(await shown(), "xml");
      assert.match(await status(page), /^Platzhalter/);
    }
    await page.keyboard.press("F8");
    assert.equal(await shown(), "text", "F8 left the person in the XML view");
    const { from, to } = await selection(page);
    assert.equal((await editorText(page)).slice(from, to), "gleich[?]");
    assert.ok(await page.isVisible("#actions"));
    assert.equal(await status(page), "", "the note of the placeholder stands at another spot");
    await page.keyboard.press("Escape");
    // The XML view the person chooses is theirs, so F8 stays there.
    await page.keyboard.press("F8");
    assert.equal(await shown(), "xml");
    await page.click("#view-xml");
    await page.locator(".cm-content").focus();
    await page.keyboard.press("F8");
    await page.keyboard.press("F8");
    assert.equal(await shown(), "xml");
    assert.ok(await page.isVisible("#actions"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-VAL-06 the first F8 takes the spot that begins at the caret, and pressed again it goes on", async () => {
  for (const view of /** @type {const} */ (["text", "xml"])) {
    const app = await letter(view);
    try {
      const { page } = app;
      const spot = async () => {
        await page.keyboard.press("F8");
        const { from, to } = await selection(page);
        await page.keyboard.press("Escape");
        return LETTER.slice(from, to);
      };
      const at = (/** @type {string} */ needle) => caretAt(page, needle);
      await at("H~~amb~~[?]");
      assert.equal(await spot(), "H~~amb~~[?]", view);
      assert.equal(await spot(), "~~amb~~", view);
      await at("gleichwertig[?]");
      assert.equal(await spot(), "gleichwertig[?]", view);
      assert.notEqual(await spot(), "gleichwertig[?]", view);
      // Every spot is reached once on the way round.
      const round = [];
      for (let i = 0; i < 7; i++) round.push((await page.keyboard.press("F8"), (await selection(page)).from, await page.keyboard.press("Escape"), (await selection(page)).from));
      assert.equal(new Set(round).size, 7, `${view}: ${round}`);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});
