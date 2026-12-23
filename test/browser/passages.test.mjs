// Passages of complete elements (TC-EDT-03) and the switch for completed end
// tags (TC-FID-04) in the trial edition test/editions/words, whose every word
// is a w element, beside the SZD edition, which restricts passages to its
// line-break element and keeps the completion on.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { launch, openLetter, sameWrites, save, startServer, status } from "./harness.mjs";
import { editorText, selectText, selection } from "./scenario.mjs";

const EDITION = fileURLToPath(new URL("../editions/words/", import.meta.url));
const BYTES = await readFile(new URL("../editions/words/data/words.tei.xml", import.meta.url));
const TEXT = BYTES.toString("utf8");
const LABELS = JSON.parse(await readFile(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8"));
const options = { bytes: BYTES, name: "words.tei.xml", expected: [] };
const TWO = '<w xml:id="w3" lemma="Karl">karl</w> <w xml:id="w4" lemma="der">der</w>';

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

/** Waits until the editor holds `expected`, since a passage with markup is written once the schema has answered. @param {import("playwright").Page} page @param {string} expected */
async function holds(page, expected) {
  for (const started = Date.now(); Date.now() - started < 30000 && (await editorText(page)) !== expected; ) await page.waitForTimeout(100);
  assert.equal(await editorText(page), expected, await status(page));
}

/** Drags the pointer from the first character of the word element `a` to the last of `b`, as a person selects in the text view. @param {import("playwright").Page} page @param {string} a @param {string} b */
async function drag(page, a, b) {
  const [from, to] = await page.evaluate(
    async ([x, y]) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const text = view.state.doc.toString();
      const start = text.indexOf(`>${x}<`) + 1;
      const end = text.indexOf(`>${y}<`, start) + 1 + y.length;
      const left = view.coordsAtPos(start, 1);
      const right = view.coordsAtPos(end, -1);
      return [{ x: left.left + 1, y: (left.top + left.bottom) / 2 }, { x: right.right - 1, y: (right.top + right.bottom) / 2 }];
    },
    [a, b],
  );
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test("TC-EDT-03 two words selected with the pointer in the text view are wrapped whole as one name, and the file saved keeps every other byte", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-content .tv-mark");
    await drag(page, "karl", "der");
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    const expected = TEXT.replace(TWO, `<persName>${TWO}</persName>`);
    await holds(page, expected);
    await save(page, /Gespeichert in/);
    sameWrites(await app.writes(), [Buffer.from(expected, "utf8")]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a passage over words, an anchor, a broken word, punctuation and a whole mark is wrapped in the XML view, and a selection that cuts a word is refused with its name", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const from = TEXT.indexOf('<w xml:id="w4"');
    const to = TEXT.indexOf("</hi>") + 5;
    const passage = TEXT.slice(from, to);
    await selectText(page, passage);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    const written = TEXT.replace(passage, `<persName>${passage}</persName>`);
    await holds(page, written);
    const after = written.indexOf("</persName>") + "</persName>".length;
    assert.deepEqual(await selection(page), { from: after, to: after }, "the caret stands after the new element, as after every edit of an action");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
    // From inside the text of „karl“ to the end of „der“: the word karl is cut.
    await selectText(page, "arl</w> <w xml:id=\"w4\" lemma=\"der\">der");
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageCuts"].replace("{element}", "w"));
    assert.ok(await page.locator('#actions button[data-action="person"]').isDisabled());
    await page.keyboard.press("Escape");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 the date part of a passage over words, which the date editor offers on its own, is wrapped with its word elements whole", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const from = TEXT.indexOf('<w xml:id="w13"');
    const to = TEXT.indexOf("1935</w>") + 8;
    await selectText(page, TEXT.slice(from, to));
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="date"]');
    await page.waitForSelector("#mark-dialog[open]");
    assert.ok(await page.isChecked("#mark-date-trim"), "the words around the date stay outside by default");
    assert.equal(await page.textContent("#mark-date-part"), "4. Januar 1935", "the date part is named as the view draws it, without its markup");
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open));
    const days = '<w xml:id="w15" lemma="4.">4.</w> <w xml:id="w16" lemma="Januar">Januar</w> <w xml:id="w17" lemma="1935">1935</w>';
    await holds(page, TEXT.replace(days, `<date when="1935-01-04">${days}</date>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 the SZD edition, which admits only its line-break element in a passage, refuses the same two words", async () => {
  const app = await openLetter(browser, szd.origin, options);
  try {
    const { page } = app;
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageRestricted"].replace("{elements}", "<lb>"));
    await page.keyboard.press("Escape");
    assert.equal(await editorText(page), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a passage over a page break is refused as a block, and one whose new element the schema does not allow around its markup is not written", { timeout: 60000 }, async () => {
  const paged = TEXT.replace('<w xml:id="w11"', '<pb n="2"/><w xml:id="w11"');
  const app = await openLetter(browser, words.origin, { ...options, bytes: Buffer.from(paged, "utf8") });
  try {
    const { page } = app;
    await selectText(page, paged.slice(paged.indexOf('<w xml:id="w10"'), paged.indexOf("hoͤrte</w>") + 10));
    await page.keyboard.press("Control+.");
    assert.equal(await status(page), LABELS["menu.passageBlock"].replace("{element}", "pb"));
    await page.keyboard.press("Escape");
    // pc holds text only, so TEI refuses words inside it.
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="punctuation"]');
    const refused = LABELS["placement.refused"].replace("{element}", "pc").split(",")[0];
    await page.waitForFunction((x) => (document.getElementById("xml-status")?.textContent ?? "").startsWith(x), refused, { timeout: 30000 });
    assert.equal(await editorText(page), paged);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 after a check of the schema without an answer the dialog names the reason, writes without the check at once and keeps only the text the marker leaves", { timeout: 60000 }, async () => {
  const marked = TEXT.replace(TWO, `{${TWO}}`);
  const app = await openLetter(browser, words.origin, { ...options, bytes: Buffer.from(marked, "utf8"), limits: { validation: 1 } });
  try {
    const { page } = app;
    await selectText(page, `{${TWO}}`);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="unclear"]');
    await page.waitForSelector("#mark-dialog[open]", { timeout: 30000 });
    assert.equal(await page.textContent("#mark-apply"), LABELS["placement.writeUnchecked"]);
    assert.ok((await page.textContent("#mark-status"))?.startsWith(LABELS["placement.timeout"].split("{schema}")[0]), await page.textContent("#mark-status"));
    assert.ok(!(await status(page)).startsWith(LABELS["placement.checking"].split("<")[0]), await status(page));
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open), null, { timeout: 5000 });
    assert.equal(await editorText(page), TEXT.replace(TWO, `<unclear>${TWO}</unclear>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 an edit while the schema checks a passage with markup leaves the wrap unwritten and says so", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    await selectText(page, TWO);
    await page.keyboard.press("Control+.");
    await page.click('#actions button[data-action="person"]');
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    const changed = LABELS["mark.changedWhileChecked"];
    for (const started = Date.now(); Date.now() - started < 30000 && (await status(page)) !== changed; ) await page.waitForTimeout(100);
    assert.equal(await status(page), changed);
    const now = await editorText(page);
    assert.ok(!now.includes("<persName>") && now.length === TEXT.length + 1, now);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-FID-04 under xmlView.completeEndTags false a start tag and a „</“ typed where no text follows write exactly the typed characters", async () => {
  const app = await openLetter(browser, words.origin, options);
  try {
    const { page } = app;
    const end = 'lemma="ihn">in</w><pc>.</pc></p>';
    await selectText(page, end, end.length, 0);
    await page.keyboard.press("Enter");
    const before = await editorText(page);
    await page.keyboard.type("<p>", { delay: 5 });
    await page.keyboard.type("</", { delay: 5 });
    const now = await editorText(page);
    assert.equal(now.length - before.length, 5, "something besides the typed characters was written");
    assert.ok(now.includes("<p></"), now);
    assert.ok(!now.includes("<p></p>"), "an end tag was completed");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** The registry of the edition with entries for the cases below. @param {any[]} more */
const withActions = (more) => async (/** @type {import("playwright").BrowserContext} */ context) => {
  const registry = JSON.parse(await readFile(new URL("../editions/words/edition/actions.json", import.meta.url), "utf8"));
  registry.actions.push(...more.map((a) => ({ views: ["xml", "text"], enabled: true, ...a })));
  await context.route("**/edition/actions.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(registry) }));
};
/** Lets every answer of the schema about an edit come late, so that a case can act while it is awaited. */
const slowSchema = async (/** @type {import("playwright").BrowserContext} */ context) => {
  await context.route("**/core/js/validate-worker.js", (route) => route.fulfill({ contentType: "text/javascript", body: 'import "./slow-first.js";\nimport "./validate-worker.js?own";\n' }));
  await context.route("**/core/js/slow-first.js", (route) => route.fulfill({ contentType: "text/javascript", body: 'self.addEventListener("message", () => { for (const until = Date.now() + 1500; Date.now() < until; ); });\n' }));
};
/** Selects a text with the menu open on it. @param {import("playwright").Page} page @param {string} text */
async function menuAt(page, text) {
  await selectText(page, text);
  await page.keyboard.press("Control+.");
  await page.waitForSelector("#actions:not([hidden])");
}

test("TC-EDT-03 a letter pressed while the schema still checks the mark before waits, says so and is carried out afterwards; Escape takes it back", { timeout: 60000 }, async () => {
  const app = await openLetter(browser, words.origin, { ...options, prepare: async (context) => {
    await slowSchema(context);
    await withActions([{ id: "phrase", label: "Wendung", key: "s", element: "seg" }])(context);
  } });
  const next = '<w xml:id="w14" lemma="der">den</w> <w xml:id="w15" lemma="4.">4.</w>';
  try {
    const { page } = app;
    await menuAt(page, TWO);
    await page.click('#actions button[data-action="person"]');
    await menuAt(page, next);
    await page.keyboard.press("s");
    assert.equal(await status(page), LABELS["menu.held"].replace("{label}", "Wendung"), "the check of the first mark has already ended, so the case shows nothing");
    const first = TEXT.replace(TWO, `<persName>${TWO}</persName>`);
    await holds(page, first.replace(next, `<seg>${next}</seg>`));
    assert.notEqual(await status(page), LABELS["menu.held"].replace("{label}", "Wendung"));
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);

    await menuAt(page, next);
    await page.click('#actions button[data-action="person"]');
    await menuAt(page, TWO);
    await page.keyboard.press("s");
    assert.equal(await status(page), LABELS["menu.held"].replace("{label}", "Wendung"));
    await page.keyboard.press("Escape");
    await holds(page, TEXT.replace(next, `<persName>${next}</persName>`));
    await page.waitForTimeout(2500);
    assert.equal(await editorText(page), TEXT.replace(next, `<persName>${next}</persName>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 an action that holds one sign is offered at one sign alone and says by its letter why it is not taken at two or at a word", async () => {
  const app = await openLetter(browser, words.origin, { ...options, prepare: withActions([{ id: "supplied", label: "Ergänzung", key: "e", element: "supplied", holds: "pc" }]) });
  try {
    const { page } = app;
    const offered = () => page.locator('#actions button[data-action="supplied"]').isVisible();
    await page.click("#view-text");
    await menuAt(page, '1935</w><pc>.</pc>');
    await page.keyboard.press("Escape");
    for (const refused of ['<w xml:id="w17" lemma="1935">1935</w><pc>.</pc>', '<w xml:id="w17" lemma="1935">1935</w>']) {
      await menuAt(page, refused);
      assert.equal(await offered(), false, refused);
      await page.keyboard.press("e");
      assert.match(await status(page), /^„Ergänzung“ umschließt genau ein Element/);
      await page.keyboard.press("Escape");
    }
    assert.equal(await editorText(page), TEXT);
    await menuAt(page, "<pc>.</pc></p>\n    </body>".slice(0, "<pc>.</pc>".length));
    assert.equal(await offered(), true);
    await page.keyboard.press("e");
    for (let i = 0; i < 300 && !(await editorText(page)).includes("<supplied>"); i++) await page.waitForTimeout(100);
    const now = await editorText(page);
    assert.match(now, /<supplied><pc>\.<\/pc><\/supplied>/);
    assert.equal(now.replace(/<\/?supplied>/g, ""), TEXT);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 Enter in a choice applies the dialog as in a line of text, and a list open for other text takes a word outside it", async () => {
  const app = await openLetter(browser, words.origin, {
    ...options,
    prepare: withActions([
      { id: "damage", label: "Schaden", key: "s", element: "damage", attributes: [{ name: "agent", label: "Ursache", values: ["water", { value: "fire", label: "Brand" }], open: true, ask: true }] },
      { id: "degree", label: "Grad", key: "g", element: "damage", fixed: { type: "degree" }, attributes: [{ name: "agent", label: "Ursache", values: ["water", "fire"], ask: true }] },
    ]),
  });
  const word = '<w xml:id="w13" lemma="Nizza">Nizza</w>';
  /** @param {string} id @param {(page: import("playwright").Page) => Promise<void>} fill @param {string} attributes */
  const applies = async (id, fill, attributes) => {
    const { page } = app;
    await menuAt(page, word);
    await page.click(`#actions button[data-action="${id}"]`);
    await page.waitForSelector("#mark-dialog[open]");
    await fill(page);
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open), null, { timeout: 30000 });
    await holds(page, TEXT.replace(word, `<damage${attributes}>${word}</damage>`));
    await page.waitForFunction(() => !!document.activeElement?.closest("#editor"), null, { timeout: 5000 });
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);
  };
  try {
    await applies("degree", async (page) => {
      await page.focus("#mark-fields select");
      await page.keyboard.press("Enter");
    }, ' type="degree"');
    await applies("damage", async (page) => {
      await page.locator("#mark-fields input").first().fill("mice");
      await page.click("#mark-apply");
    }, ' agent="mice"');
    await applies("damage", async (page) => {
      await page.locator("#mark-fields input").first().fill("Brand");
      await page.click("#mark-apply");
    }, ' agent="fire"');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-18 a refusal over an anchor of the apparatus names the entry it belongs to, not the element", async () => {
  const text = TEXT.replace(">karl</w>", '>ka<anchor xml:id="n1-s"/>rl</w>');
  const source = await readFile(new URL("../editions/words/edition/edition.js", import.meta.url), "utf8");
  const slot = 'apparatus: { label: "Kommentare", container: "noteGrp", entry: "note", from: "target", to: "targetEnd", anchor: "anchor", ids: { start: "n{key}-s", end: "n{key}-e" }, texts: [{ label: "Text" }] },';
  const app = await openLetter(browser, words.origin, {
    ...options,
    bytes: Buffer.from(text, "utf8"),
    prepare: (context) => context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: source.replace("export default {", `export default { ${slot}`) })),
  });
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    await selectText(page, '<w xml:id="w3" lemma="Karl">ka<anchor xml:id="n1-s"/>rl</w>');
    await page.keyboard.press("Delete");
    assert.ok((await status(page)).includes(LABELS["apparatus.anchorLabel"].replace("{label}", "Kommentare")), await status(page));
    assert.equal(await editorText(page), text);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-02 the mark dialog says that the passage changed while it was open and writes nothing", async () => {
  const app = await openLetter(browser, words.origin, { ...options, prepare: withActions([{ id: "damage", label: "Schaden", key: "s", element: "damage", attributes: [{ name: "agent", label: "Ursache", kind: "text", ask: true }] }]) });
  try {
    const { page } = app;
    await menuAt(page, TWO);
    await page.click('#actions button[data-action="damage"]');
    await page.waitForSelector("#mark-dialog[open]");
    await page.locator("#mark-fields input").first().fill("water");
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const at = view.state.doc.toString().indexOf(">karl<") + 1;
      view.dispatch({ changes: { from: at, insert: "x" } });
    });
    await page.click("#mark-apply");
    await page.waitForFunction(() => !(/** @type {HTMLDialogElement} */ (document.getElementById("mark-dialog")).open), null, { timeout: 5000 });
    assert.equal(await status(page), LABELS["mark.stale"]);
    assert.equal(await editorText(page), TEXT.replace(">karl<", ">xkarl<"));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-03 a waiting letter stays with the selection it was chosen for, and what is not carried out is said", { timeout: 90000 }, async () => {
  const app = await openLetter(browser, words.origin, { ...options, prepare: async (context) => {
    await slowSchema(context);
    await withActions([{ id: "phrase", label: "Wendung", key: "s", element: "seg" }])(context);
  } });
  const next = '<w xml:id="w14" lemma="der">den</w> <w xml:id="w15" lemma="4.">4.</w>';
  const dropped = LABELS["menu.heldDropped"].replace("{label}", "Wendung");
  const person = TEXT.replace(TWO, `<persName>${TWO}</persName>`);
  try {
    const { page } = app;
    const says = (/** @type {string} */ text) => page.waitForFunction((want) => document.getElementById("xml-status")?.innerText === want, text, { timeout: 30000 });
    /** Chooses the person, then the phrase at `text` while the schema is asked. @param {string} text */
    const both = async (text) => {
      await menuAt(page, TWO);
      await page.click('#actions button[data-action="person"]');
      await menuAt(page, text);
      await page.keyboard.press("s");
    };
    // The selection grows while the letter waits, the menu still open.
    await both(next);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const { from, to } = view.state.selection.main;
      view.dispatch({ selection: { anchor: from, head: to + 40 } });
    });
    await says(dropped);
    assert.equal(await editorText(page), person);
    await page.keyboard.press("Escape");
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector(".cm-content")).focus());
    await page.keyboard.press("Control+z");
    assert.equal(await editorText(page), TEXT);

    // Another letter for a third selection takes the place of the one waiting.
    await both(next);
    await menuAt(page, '<w xml:id="w16" lemma="Januar">Januar</w> <w xml:id="w17" lemma="1935">1935</w>');
    await page.keyboard.press("s");
    assert.ok((await status(page)).startsWith(dropped), await status(page));
    await holds(page, person.replace('<w xml:id="w16" lemma="Januar">Januar</w> <w xml:id="w17" lemma="1935">1935</w>', (s) => `<seg>${s}</seg>`));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
