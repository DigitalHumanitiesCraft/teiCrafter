// The text view: the same document with the markup hidden. Annotating in it,
// undo across the switch, refused edits that cut markup, the card of a marked
// passage, Enter as a new line, the layout by <lb/>, CRLF, a malformed
// document, and the place, organisation and date actions. Saved bytes are
// compared with the original plus exactly the expected edits. Ported from the
// text view run of the single script that held the browser checks before; each check keeps its name from there.
// The complete sweep of both documents is not part of the suite; by hand, from the repository root: TEXTVIEW_LONG_SWEEP=1 node --test --test-name-pattern="complete sweep" browser/text-view.test.mjs

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { launch, openFromDisk, openLetter, press, started, startServer, status } from "./harness.mjs";
import { ORIGINAL, bareLf, caretAt, doubleClickWord, editorText, label, paste, pressed, scenario, selectText, selection, shownText, validate } from "./scenario.mjs";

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

// The editor hands bytes to the writable stream of a handle, where the old script
// stored the strings it was given. The stubs below decode the bytes as UTF-8
// without dropping a byte order mark, so the checks compare text as before.
test("the text view: annotating, undo across the switch, refused edits, the mark card, layout, CRLF, a malformed document, places and dates", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open, startUrl }) => {
    const noLb = ORIGINAL.replace(/<lb\/>/g, "");
    const files = {
      a: { name: "A.tei.xml", text: ORIGINAL },
      crlf: { name: "crlf.tei.xml", text: ORIGINAL.replace(/\n/g, "\r\n") },
      nolb: { name: "nolb.tei.xml", text: noLb },
      broken: { name: "kaputt.tei.xml", text: ORIGINAL.replace("</TEI>", "") },
    };
    const { page, errors } = await open(
      { colorScheme: "light" },
      (served) => {
        Object.assign(window, { __writes: [], __next: "a" });
        const make = (key) => ({
          name: served[key].name,
          getFile: async () => new File([window.__writes.filter((w) => w.key === key).at(-1)?.data ?? served[key].text], served[key].name, { lastModified: 1761800000000 + window.__writes.length }),
          createWritable: async () => ({ write: async (data) => window.__writes.push({ key, data: typeof data === "string" ? data : new TextDecoder("utf-8", { ignoreBOM: true }).decode(data) }), close: async () => {} }),
        });
        const handles = Object.fromEntries(Object.keys(served).map((k) => [k, make(k)]));
        window.showOpenFilePicker = async () => [handles[window.__next]];
        window.showSaveFilePicker = async () => handles[window.__next];
      },
      files,
    );
    const openFile = async (key) => {
      await page.evaluate((k) => (window.__next = k), key);
      await openFromDisk(page);
      await page.waitForTimeout(700);
    };
    const lastWrite = () => page.evaluate(() => window.__writes.at(-1)?.data ?? "");

    check("the XML view opens first", (await pressed(page, "view-xml")) && !(await pressed(page, "view-text")) && (await page.locator(".cm-textview").count()) === 0);
    check("the view switch explains both views", (await page.getAttribute("#view-xml", "data-tip")) === "TEI-Quelltext" && (await page.getAttribute("#view-text", "data-tip")) === "Lesetext mit Auszeichnungen\nZum Annotieren Text markieren");
    await openFile("a");
    await doubleClickWord(page, "Herr Reichner", "Reichner");
    const before = await selection(page);
    await page.click("#view-text");
    await page.waitForTimeout(400);
    const visible = await shownText(page);
    check(
      "the text view hides header, tags and line numbers",
      (await page.locator(".cm-textview").count()) === 1 && !visible.includes("<") && !visible.includes("Machine-generated") && (await page.locator(".cm-lineNumbers").count()) === 0,
    );
    check("a letter with <lb/> opens in lines", (await pressed(page, "layout-lines")) && visible.includes("Vor allem erinnere ich daran, dass ich am 10. mit dem Conte\n"), JSON.stringify(visible.slice(0, 200)));
    check("page breaks show as dividers", (await page.locator(".tv-page", { hasText: "Seite 1" }).count()) === 1);
    check("the selection survives the switch", JSON.stringify(await selection(page)) === JSON.stringify(before), JSON.stringify([before, await selection(page)]));
    check("the toolbar stays one row in the text view", (await page.locator(".pane-text .toolbar").first().boundingBox()).height < 50);

    // A pointer selection across paragraphs is ordinary reading: no menu, no
    // message. Asking for the menu explains it calmly in the words of the view.
    // A selection across a line break alone may be annotated, see below.
    const wordPoint = (word) =>
      page.locator(".cm-line", { hasText: word }).first().evaluate((el, w) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const i = n.textContent.indexOf(w);
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + w.length);
          const b = r.getBoundingClientRect();
          return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        }
        return null;
      }, word);
    await page.locator(".cm-line", { hasText: "Liebe Frau" }).first().scrollIntoViewIfNeeded();
    const [p1, p2] = [await wordPoint("Meingast"), await wordPoint("allem")];
    const statusBefore = await label(page, "#xml-status");
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.down();
    await page.mouse.move(p2.x, p2.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    check(
      "a pointer selection across paragraphs opens no menu and no message",
      (await page.isHidden("#actions")) && (await label(page, "#xml-status")) === statusBefore && (await page.getAttribute("#xml-status", "data-state")) !== "error",
      await label(page, "#xml-status"),
    );
    await page.keyboard.press("Control+.");
    await page.waitForTimeout(200);
    check(
      "asking for the menu there explains it calmly by the restriction of the edition",
      (await label(page, "#xml-status")).startsWith("Diese Edition lässt in einer Auszeichnung nur Text und die Elemente <lb> zu") && (await page.getAttribute("#xml-status", "data-state")) === "",
      await label(page, "#xml-status"),
    );
    check("the refused menu takes the next letter with its actions disabled", (await page.isVisible("#actions")) && (await page.locator("#actions [data-action='person']").isDisabled()));
    await page.keyboard.press("p");
    await page.keyboard.press("Escape");

    // Annotating a person in the text view writes the same markup as in XML.
    await doubleClickWord(page, "Herr Reichner", "Reichner");
    await page.keyboard.press("Control+.");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#mark-ref-registers .result", { timeout: 20000 });
    await page.locator("#mark-ref-registers .result", { hasText: "SZDPER.2188" }).click();
    await page.click("#mark-apply");
    await page.waitForTimeout(400);
    const person = 'Herr <persName ref="#SZDPER.2188">Reichner</persName>';
    const annotated = ORIGINAL.replace("Herr Reichner", person);
    check("a person annotated in the text view is the same markup", (await editorText(page)) === annotated);
    check("the person shows underlined in blue", (await page.locator(".tv-el-persName", { hasText: "Reichner" }).count()) === 1);

    // Undo and redo reach across the switch: one document, one history.
    await page.click("#view-xml");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const undone = (await editorText(page)) === ORIGINAL;
    await page.keyboard.press("Control+y");
    await page.waitForTimeout(300);
    check("undo across the switch takes back the text-view edit, redo restores it", undone && (await editorText(page)) === annotated);
    await page.click("#view-text");
    await page.waitForTimeout(300);

    // An edit that would cut hidden markup is refused and says why.
    await selectText(page, person, 3, 8);
    await page.keyboard.press("Delete");
    await page.waitForTimeout(200);
    check(
      "deleting into hidden markup is refused with a reason",
      (await editorText(page)) === annotated &&
        (await label(page, "#xml-status")) === "Hier liegt eine Auszeichnung; zum Entfernen die Markierung öffnen." &&
        (await page.getAttribute("#xml-status", "data-state")) === "",
      await label(page, "#xml-status"),
    );
    // Typed markup characters become text, so the document stays well-formed.
    await caretAt(page, "Hotel Westminster", 5);
    await page.keyboard.type("<&");
    await page.waitForTimeout(400);
    check(
      "typed < and & become references and the document stays well-formed",
      (await editorText(page)).includes("Hotel&lt;&amp; Westminster") && (await shownText(page)).includes("Hotel<& Westminster") && (await label(page, "#wf-label")) === "Wohlgeformt",
    );
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    // Enter on a marked passage opens its card; Escape returns to the text.
    await caretAt(page, "Reichner</persName>", 3);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    check(
      "Enter on a mark opens its card with the identity",
      (await page.isVisible("#mark-card")) && (await label(page, "#mark-card-title")) === "Person" && (await label(page, "#mark-card-detail")).includes("SZDPER.2188") && (await page.evaluate(() => document.activeElement?.id === "mark-card-change")),
      await label(page, "#mark-card-detail"),
    );
    await page.keyboard.press("Escape");
    check("Escape closes the card and returns to the text", !(await page.isVisible("#mark-card")) && (await page.evaluate(() => document.activeElement?.classList.contains("cm-content"))));
    await caretAt(page, "Reichner</persName>", 3);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    await page.click("#mark-card-remove");
    await page.waitForTimeout(300);
    const removed = (await editorText(page)) === ORIGINAL;
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    check("Entfernen unwraps the passage in one undoable step", removed && (await editorText(page)) === annotated);

    // Enter elsewhere starts a new transcription line.
    await caretAt(page, "Ihr\n", 0);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    check("Enter in the text starts a new line with <lb/>", (await editorText(page)).includes("Mit besten Grüssen \n        <lb/>Ihr"));
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    // F8 works in the text view and its action applies to the hidden source.
    await caretAt(page, person, person.length);
    await page.keyboard.press("F8");
    await page.waitForTimeout(300);
    const suggested = await page.evaluate(() => document.activeElement?.dataset.action);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const afterF8 = annotated.replace("{wenn ich ihm meine Bücher gebe}", "<add>wenn ich ihm meine Bücher gebe</add>");
    check("F8 in the text view selects the next spot and Enter applies its action", suggested === "add" && (await editorText(page)) === afterF8, suggested);
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    check("saving after annotating in the text view is byte-exact", (await lastWrite()) === afterF8);

    // Places: without an identifier as not yet linked, with one from the GND.
    await doubleClickWord(page, "Hotel Westminster", "Nizza");
    await page.waitForTimeout(200);
    await page.click("#actions [data-action='place']");
    await page.waitForTimeout(200);
    check("the place dialog previews a placeName without reference", (await label(page, "#mark-preview")) === "<placeName>Nizza</placeName>" && (await page.isVisible("#mark-unlinked")));
    // Applying without an identifier asks for one, as for a person; the place is marked without one on request.
    await page.click("#mark-apply");
    check("applying a place without identifier asks for one", (await page.isVisible("#mark-dialog")) && (await label(page, "#mark-status")).startsWith("Bitte einen Treffer wählen"));
    await page.click("#mark-unlinked");
    await page.waitForTimeout(300);
    check("a place without identifier is marked without @ref", (await editorText(page)).includes("<placeName>Nizza</placeName>, den"));
    await caretAt(page, "Nizza</placeName>", 2);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    check("its card says not yet linked", (await label(page, "#mark-card-title")) === "Ort" && (await label(page, "#mark-card-detail")) === "noch nicht verknüpft");
    await page.keyboard.press("Escape");
    await doubleClickWord(page, "Berlin N.W.21", "Berlin");
    await page.keyboard.press("Control+.");
    await page.keyboard.press("o");
    await page.waitForTimeout(200);
    await page.click("#mark-ref-search");
    await page.waitForSelector("#mark-ref-authority .result", { timeout: 10000 });
    await page.locator("#mark-ref-authority .result", { hasText: "4005728-8" }).click();
    check("a GND place fills the preview with its GeoNames link", (await label(page, "#mark-preview")) === '<placeName ref="http://d-nb.info/gnd/4005728-8 http://www.geonames.org/2950159">Berlin</placeName>');
    await page.click("#mark-apply");
    await page.waitForTimeout(300);

    // An organisation from the SZD index is referenced by the GND of its entry.
    await selectText(page, "Viking Press", 0, "Viking Press".length);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("g");
    await page.waitForSelector("#mark-ref-registers .result", { timeout: 5000 });
    check(
      "the organisation dialog offers the index entry first",
      (await label(page, "#mark-title")) === "Organisation" && (await page.locator("#mark-ref-registers .result").first().textContent()).includes("SZDORG.61"),
      await page.locator("#mark-ref-registers .result").first().textContent(),
    );
    await page.locator("#mark-ref-registers .result").first().click();
    check("its preview uses the GND of the entry", (await label(page, "#mark-preview")) === '<orgName ref="http://d-nb.info/gnd/10102943-3">Viking Press</orgName>', await label(page, "#mark-preview"));
    await page.click("#mark-apply");
    await page.waitForTimeout(300);

    // A name broken across lines becomes one element holding the <lb/>, here
    // marked without a reference, which leaves it an open spot.
    const brokenFrom = ORIGINAL.indexOf("H~~amb~~[?]");
    await selectText(page, "H~~amb~~[?]", 0, ORIGINAL.indexOf("Goetzfried") + "Goetzfried".length - brokenFrom);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("p");
    await page.waitForTimeout(300);
    check("a selection across a line break opens the person dialog with the plain name", (await label(page, "#mark-text")) === "Hamb Goetzfried", await label(page, "#mark-text"));
    await page.click("#mark-unlinked");
    await page.waitForTimeout(300);
    check("the broken name is marked as one person without reference", (await page.locator(".tv-el-persName", { hasText: "Goetzfried" }).count()) >= 1);

    // A date with words around it is trimmed to the date and given an ISO value.
    await selectText(page, "Nizza</placeName>, den 4.Januar 1935.", "Nizza</placeName>, ".length, "den 4.Januar 1935.".length);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("d");
    await page.waitForTimeout(300);
    check(
      "the date dialog proposes the ISO value and the trimmed date part",
      (await page.inputValue("#mark-when")) === "1935-01-04" && (await page.isChecked("#mark-date-trim")) && (await label(page, "#mark-date-part")) === "4.Januar 1935" && (await label(page, "#mark-preview")) === '<date when="1935-01-04">4.Januar 1935</date>',
      await label(page, "#mark-preview"),
    );
    await page.fill("#mark-when", "1935-13");
    await page.click("#mark-apply");
    check("an invalid date is not written", (await page.isVisible("#mark-dialog")) && (await label(page, "#mark-status")).includes("kein Datum"));
    await page.fill("#mark-when", "1935-01-04");
    await page.click("#mark-apply");
    await page.waitForTimeout(300);
    // An incomplete date is completed from the letter's date and marked inferred.
    await selectText(page, "am 10. mit", 3, 3);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("d");
    await page.waitForTimeout(300);
    check(
      "„10.“ is proposed from the letter date as inferred",
      (await page.inputValue("#mark-when")) === "1935-01-10" && (await page.inputValue("#mark-cert")) === "low" && (await label(page, "#mark-preview")) === '<date when="1935-01-10" cert="low">10.</date>',
      await label(page, "#mark-preview"),
    );
    // The certainty is a choice of the TEI values under readable names, and the file gets the TEI value.
    const certainty = await page.locator("#mark-cert option").allInnerTexts();
    check("the certainty is chosen from named TEI values", (await page.locator("select#mark-cert").count()) === 1 && ["gering (low)", "mittel (medium)", "hoch (high)", "unbekannt (unknown)"].every((o) => certainty.includes(o)), certainty.join(" | "));
    await page.click("#mark-apply");
    await page.waitForTimeout(300);
    const placesAndDate = afterF8
      .replace("Westminster                                Nizza, den 4.Januar 1935.", 'Westminster                                <placeName>Nizza</placeName>, den <date when="1935-01-04">4.Januar 1935</date>.')
      .replace("Berlin N.W.21", '<placeName ref="http://d-nb.info/gnd/4005728-8 http://www.geonames.org/2950159">Berlin</placeName> N.W.21')
      .replace("die Viking Press,", 'die <orgName ref="http://d-nb.info/gnd/10102943-3">Viking Press</orgName>,')
      .replace("am 10. mit", 'am <date when="1935-01-10" cert="low">10.</date> mit')
      .replace("H~~amb~~[?]\n        <lb/>Goetzfried", "<persName>H~~amb~~[?]\n        <lb/>Goetzfried</persName>");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    check("places, the organisation and the date are saved as exactly these elements", (await lastWrite()) === placesAndDate);
    check("the places and the date are valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));

    // The layout follows the document, and a choice is remembered for its kind.
    await openFile("nolb");
    check("a document without <lb/> opens in flowing text", (await pressed(page, "view-text")) && (await pressed(page, "layout-flow")));
    await press(page, "#layout-lines");
    await openFile("a");
    check("a letter with <lb/> still opens in lines", await pressed(page, "layout-lines"));
    await press(page, "#layout-flow");
    await openFile("a");
    check("the chosen layout is remembered for documents with <lb/>", await pressed(page, "layout-flow"));
    await press(page, "#layout-lines");

    // CRLF: an action in the text view inserts no bare LF and saves byte-exact.
    await openFile("crlf");
    await caretAt(page, "Herr Reichner", 0);
    await page.keyboard.press("F8");
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    const crlfSaved = await lastWrite();
    check(
      "a CRLF letter annotated in the text view keeps CRLF",
      crlfSaved === files.crlf.text.replace("{wenn ich ihm meine Bücher gebe}", "<add>wenn ich ihm meine Bücher gebe</add>") && bareLf(crlfSaved) === 0,
    );

    // A malformed document cannot enter the text view and says why.
    await openFile("broken");
    check("a malformed document opens in XML", await pressed(page, "view-xml"));
    // aria-disabled keeps the button reachable, so clicking it explains the refusal.
    await page.click("#view-text", { force: true });
    await page.waitForTimeout(200);
    check(
      "it refuses the text view with the reason",
      (await pressed(page, "view-xml")) && (await label(page, "#xml-status")).startsWith("Die Textansicht braucht ein wohlgeformtes Dokument.") && (await page.getAttribute("#view-text", "aria-disabled")) === "true",
      await label(page, "#xml-status"),
    );
    // The choice of the text view is remembered for the next visit.
    await openFile("a");
    await page.click("#view-text");
    const again = await page.context().newPage();
    await again.goto(startUrl);
    await started(again);
    await again.waitForFunction(() => document.getElementById("page-label").textContent.includes("von"), null, { timeout: 30000 });
    await again.waitForTimeout(500);
    check("the text view is remembered per browser", (await again.getAttribute("#view-text", "aria-pressed")) === "true");
    await again.emulateMedia({ colorScheme: "dark" });
    await again.waitForTimeout(300);
    await again.setViewportSize({ width: 900, height: 800 });
    await again.waitForTimeout(400);
    check("the text toolbar stays one row at 900 px", (await again.locator(".pane-text .toolbar").first().boundingBox()).height < 50);
    await again.close();
    check("no console errors (text view run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

/**
 * The scroll position of the editor once it holds still over three animation
 * frames, since the editor scrolls to a selection in its measure cycles.
 * @param {import("playwright").Page} page
 */
const settledScroll = (page) =>
  page.evaluate(async () => {
    const scroller = /** @type {HTMLElement} */ (document.querySelector(".cm-scroller"));
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    let last = -1;
    let still = 0;
    while (still < 3) {
      await frame();
      still = scroller.scrollTop === last ? still + 1 : 0;
      last = scroller.scrollTop;
    }
    return last;
  });

/** Waits until the editor holds `expected`, at most five seconds. @param {import("playwright").Page} page @param {string} expected */
const textIs = (page, expected) =>
  page
    .waitForFunction(async (e) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.sliceDoc() === e;
    }, expected, { timeout: 5000 })
    .catch(() => {});

test("finding 1: the menu shows no letters; after a pointer selection the focus stays in the text and no shortcut is announced, with the menu focused by Ctrl+. the letter is announced and works, and the tooltip names it", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    const before = await app.text();
    await doubleClickWord(page, "Herr Reichner", "Reichner");
    await page.waitForSelector("#actions:not([hidden])");
    const shortcuts = () => page.evaluate(() => [...document.querySelectorAll("#actions [aria-keyshortcuts]")].length);
    assert.equal(await page.locator("#actions kbd").count(), 0, "the menu shows a letter");
    assert.equal(await page.evaluate(() => document.querySelector("#actions")?.contains(document.activeElement)), false, "the pointer selection moved the focus into the menu");
    assert.equal(await shortcuts(), 0, "a key shortcut is announced that would type over the selection");
    assert.match((await page.getAttribute("#actions [data-action='person']", "data-tip")) ?? "", /Taste P/);
    await page.keyboard.press("Control+.");
    await page.waitForFunction(() => document.querySelector("#actions")?.contains(document.activeElement));
    assert.ok((await shortcuts()) > 0, "the focused menu announces no shortcut");
    await page.keyboard.press("Escape");
    assert.equal(await app.text(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 a control character pasted into the text view is refused with its code point and place: the status says so and the document stays as it was", async () => {
  const app = await openLetter(browser, server.origin, { device: { viewport: { width: 1280, height: 520 } } });
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    // A line further down, so the editor has scrolled before the paste.
    await caretAt(page, "Lesung durch den Geist");
    await settledScroll(page);
    // In the upper part of a view with text below it, since a line at the lower edge follows when the message takes a line from the text (workplace.test.mjs).
    await page.evaluate(() => (/** @type {Element} */ (document.querySelector("#editor .cm-scroller")).scrollTop += 40));
    const before = await app.text();
    const kept = await settledScroll(page);
    const where = await selection(page);
    assert.ok(kept > 0, "the editor did not scroll to the line");
    const message = "Nichts geschrieben: Der eingefügte Text enthält als 3. Zeichen U+0007, und XML 1.0 erlaubt dieses Zeichen nicht.";
    await paste(page, "Ho\u0007tel ");
    await page.waitForFunction((m) => document.getElementById("xml-status")?.innerText === m, message, { timeout: 5000 }).catch(() => {});
    assert.equal(await status(page), message);
    assert.equal(await app.text(), before, "the refused paste wrote into the document");
    assert.deepEqual(await selection(page), where, "the refusal moved the caret");
    assert.equal(await settledScroll(page), kept, "the refusal scrolled the editor");
    // The same paste without the character is written, escaped where it has to be.
    await paste(page, "Ho<tel ");
    const at = before.indexOf("Lesung durch den Geist");
    const expected = `${before.slice(0, at)}Ho&lt;tel ${before.slice(at)}`;
    await textIs(page, expected);
    assert.equal(await app.text(), expected);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 text typed right after switching to the text view and after Ctrl+Home lands before the first visible text, never before the XML declaration", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const before = await app.text();
    const at = before.indexOf("Hotel Westminster");
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    await page.focus(".cm-content");
    await page.keyboard.type("X");
    const first = `${before.slice(0, at)}X${before.slice(at)}`;
    await textIs(page, first);
    assert.equal(await app.text(), first);
    const line = page.locator(".cm-line", { hasText: "Liebe Frau Meingast" }).first();
    await line.click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.type("Y");
    const second = `${before.slice(0, at)}YX${before.slice(at)}`;
    await textIs(page, second);
    assert.equal(await app.text(), second);
    assert.ok(await page.$(".cm-textview"), "the view left the text view");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// TC-SEC-02, third round, driven by keys.
const COMMAND = "Dieser Befehl arbeitet auf Quelltextzeilen und steht nur in der XML-Ansicht zur Verfügung.";
const SOURCE_NOTE = " Die XML-Ansicht zeigt den Quelltext.";
/** A small TEI document whose <body> holds `body`, as bytes the editor opens. @param {string} body */
const probe = (body) =>
  Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0">\n  <teiHeader>\n    <fileDesc><titleStmt><title>T</title></titleStmt><publicationStmt><p>x</p></publicationStmt><sourceDesc><p>x</p></sourceDesc></fileDesc>\n  </teiHeader>\n  <text>\n    <body>\n      ${body}\n    </body>\n  </text>\n</TEI>\n`,
    "utf8",
  );
/** Opens bytes in the text view. @param {Buffer} bytes */
async function openText(bytes) {
  const app = await openLetter(browser, server.origin, { bytes, name: "probe.xml", expected: [] });
  await app.page.click("#view-text");
  await app.page.waitForSelector(".cm-textview");
  return app;
}
/** Waits until the status area says `message`, at most five seconds. @param {import("playwright").Page} page @param {string} message */
const statusIs = (page, message) => page.waitForFunction((m) => document.getElementById("xml-status")?.innerText === m, message, { timeout: 5000 }).catch(() => {});

test("Tab in the text view does nothing and says nothing, and Escape then Tab leaves the editor", async () => {
  const app = await openText(probe("<p>eins<lb/>\n      zwei</p>"));
  try {
    const { page } = app;
    const before = await app.text();
    await caretAt(page, "zwei", 2);
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById("xml-status")).innerText = ""; });
    await page.keyboard.press("Tab");
    await page.waitForTimeout(300);
    assert.equal(await status(page), "");
    assert.equal(await app.text(), before);
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest(".cm-content")), "Tab left the editor");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    assert.ok(await page.evaluate(() => !document.activeElement?.closest(".cm-content")), "Escape then Tab kept the focus in the editor");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 Shift+Tab, Ctrl+[ and Ctrl+] in a transcription line are refused as commands on source lines, and nothing changes", async () => {
  const app = await openText(probe("<p>eins<lb/>\n      zwei</p>"));
  try {
    const { page } = app;
    const before = await app.text();
    for (const key of ["Shift+Tab", "Control+BracketLeft", "Control+BracketRight"]) {
      await caretAt(page, "zwei", 2);
      await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById("xml-status")).innerText = ""; });
      await page.keyboard.press(key);
      await statusIs(page, COMMAND);
      assert.equal(await status(page), COMMAND, key);
      assert.equal(await app.text(), before, key);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 Backspace and Delete beside an element the view draws nothing for or a comment take the characters drawn beside the caret and keep what stands between", async () => {
  for (const piece of ['<anchor xml:id="a1"/>', "<!-- note -->"]) {
    const app = await openText(probe(`<p>abc${piece}def</p>`));
    try {
      const { page } = app;
      const before = await app.text();
      await caretAt(page, "def");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Delete");
      const expected = before.replace(`abc${piece}def`, `ab${piece}ef`);
      await textIs(page, expected);
      assert.equal(await app.text(), expected);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("TC-SEC-02 a main text without visible text says so in the view, and a typed key gives the reason", async () => {
  const app = await openText(probe("<p/>"));
  try {
    const { page } = app;
    assert.ok((await shownText(page)).includes("Der Haupttext enthält noch keinen Text. Die XML-Ansicht zeigt den Quelltext."), await shownText(page));
    const before = await app.text();
    await page.click(".cm-content");
    await page.keyboard.type("W");
    const message = "Nichts geschrieben: Im Haupttext steht noch kein Text, hinter den sich schreiben ließe. Die XML-Ansicht zeigt den Quelltext.";
    await statusIs(page, message);
    assert.equal(await status(page), message);
    assert.equal(await app.text(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 Ctrl+Home and Ctrl+End place the caret at the start and the end of the main text, and typing lands there", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const before = await app.text();
    const first = before.indexOf("Hotel Westminster");
    const last = before.indexOf("Lesung durch den Geist erteilt") + "Lesung durch den Geist erteilt".length;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    await caretAt(page, "Liebe Frau Meingast");
    await page.keyboard.press("Control+Home");
    await page.waitForFunction(async (f) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.selection.main.head === f;
    }, first, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(await selection(page), { from: first, to: first }, "the caret after Ctrl+Home");
    await page.keyboard.press("Control+End");
    await page.waitForFunction(async (l) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.selection.main.head === l;
    }, last, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(await selection(page), { from: last, to: last }, "the caret after Ctrl+End");
    await page.keyboard.type("Z");
    const typed = `${before.slice(0, last)}Z${before.slice(last)}`;
    await textIs(page, typed);
    assert.equal(await app.text(), typed);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// TC-SEC-02, fourth round.
const UNDONE = "Rückgängig gemacht: eine Änderung am Quelltext, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt sie.";
const REDONE = "Wiederhergestellt: eine Änderung am Quelltext, die die Textansicht nicht zeigt. Die XML-Ansicht zeigt sie.";

test("TC-SEC-02 Ctrl+Z in the text view takes back an attribute added in the XML view and says that a change the view does not show was undone, and Ctrl+Y says that it was restored", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const before = await app.text();
    const p = before.indexOf("<p>", before.indexOf("<body")) + 2;
    const added = `${before.slice(0, p)} rend="x"${before.slice(p)}`;
    await page.evaluate(async (at) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))).dispatch({ changes: { from: at, insert: ' rend="x"' }, userEvent: "input.type" });
    }, p);
    await textIs(page, added);
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    const shown = await shownText(page);
    await page.focus(".cm-content");
    await page.keyboard.press("Control+z");
    await statusIs(page, UNDONE);
    assert.equal(await status(page), UNDONE);
    assert.equal(await app.text(), before);
    assert.equal(await shownText(page), shown);
    await page.keyboard.press("Control+y");
    await statusIs(page, REDONE);
    assert.equal(await status(page), REDONE);
    assert.equal(await app.text(), added);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/**
 * The sweep of a document in the text view, run in the page. The arrow keys
 * walk from Ctrl+Home to the end and back, or over a passage from the text
 * `span[0]` to the text `span[1]`; each press has to move the caret on
 * screen. At every place they reach, every deleting key runs: Backspace,
 * Delete and their word variants as keys, the line variants of the Mac keymap
 * as its commands. The editor is one of its own in the page, made by the
 * editor module with the text view of the edition's configuration, so that a
 * key costs no round of the application's checks. The judge is the page, not
 * the text view: what the view draws is the text of its content element, a
 * refusal is what the view hands on. A key that changes the source has to change what is drawn and leave a
 * document the browser's parser reads; a refusal has to be true where it is
 * given; silence is allowed only at the ends of the main text and, for the
 * backward keys, at the start of a paragraph.
 * @param {import("playwright").Page} page @param {string} doc @param {"lines" | "flow"} layout @param {[string, string] | null} span
 */
const sweep = (page, doc, layout, span = null) =>
  page.evaluate(async ([doc, layout, span]) => {
    const { defaultKeymap } = await import("./core/vendor/codemirror/codemirror.js");
    const { createEditor } = await import("./core/js/editor.js");
    const { textView } = await import("./core/js/textview.js");
    const { openWorkFor } = await import("./core/js/openwork.js");
    const { default: source } = await import("./edition/edition.js");
    const { openSpots } = await import("./core/js/state.js");
    const { loadActions } = await import("./core/js/actions.js");
    const detectors = openWorkFor(loadActions(await (await fetch("edition/actions.json")).json()), source.openWork);
    /** @type {string[]} */
    const said = [];
    const hooks = { openWork: (/** @type {string} */ t) => openSpots(t, detectors), onRefuse: (/** @type {string} */ m) => said.push(m), onPage() {}, onMarkKey() {} };
    const host = document.createElement("div");
    host.style.cssText = "position: fixed; inset: 0; z-index: 2147483647; background: white; overflow: visible";
    document.body.append(host);
    const nothing = () => {};
    const editor = createEditor(host, { elements: [], keys: [], onChange: nothing, onCaret: nothing, onZoom: nothing, onScroll: nothing, onPointerSelect: nothing });
    editor.setText(doc);
    editor.present(textView(source.textView, hooks, /** @type {"lines" | "flow"} */ (layout)).extension);
    const { view } = editor;
    const content = view.contentDOM;
    const statusLine = { get innerText() { return said.join(" / "); }, set innerText(_v) { said.length = 0; } };
    const orig = view.state.doc.toString();
    const drawn = () => content.innerText;
    const drawn0 = drawn();
    const head = () => view.state.selection.main.head;
    /** Where the caret stands on screen. */
    const spot = () => {
      const c = view.coordsAtPos(head());
      return c ? `${Math.round(c.left)},${Math.round(c.top)}` : "none";
    };
    const press = (/** @type {string} */ key, mods = {}) => content.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods }));
    // The view reports a refusal through a microtask.
    const settle = () => new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
    const ctx = (/** @type {number} */ h) => JSON.stringify(`${orig.slice(Math.max(0, h - 15), h)}|${orig.slice(h, h + 15)}`);
    /** @type {string[]} */
    const problems = [];
    view.focus();
    press("End", { ctrlKey: true });
    const last = head();
    press("Home", { ctrlKey: true });
    const first = head();
    const [from, to] = span ? [orig.indexOf(span[0]), orig.indexOf(span[1]) + span[1].length] : [0, orig.length];
    if (span) view.dispatch({ selection: { anchor: from } });
    const places = new Set([head()]);
    let presses = 0;
    for (const key of ["ArrowRight", "ArrowLeft"]) {
      for (let i = 0; i <= orig.length; i++) {
        const h = head();
        if (key === "ArrowRight" ? h > to : h < from) break;
        const s = spot();
        press(key);
        presses++;
        if (head() === h) {
          if (key === "ArrowRight" ? h !== last && h <= to : h !== first && h >= from) problems.push(`${key} at ${ctx(h)} does not move, and the caret stands at no end of the text`);
          break;
        }
        places.add(head());
        if (spot() === s) problems.push(`${key} from ${ctx(h)} to ${ctx(head())} moves nothing on screen`);
        if ((key === "ArrowRight") !== head() > h) problems.push(`${key} from ${ctx(h)} goes the other way`);
      }
    }
    if (!span && head() !== first) problems.push(`ArrowLeft stops at ${ctx(head())}, not at the start`);
    const sorted = [...places].sort((a, b) => a - b);
    if (!span && sorted.at(-1) !== last) problems.push(`ArrowRight stops at ${ctx(sorted.at(-1) ?? 0)}, not at the end`);
    const mac = (/** @type {string} */ k) => /** @type {(v: EditorView) => boolean} */ (defaultKeymap.find((b) => b.mac === k && !b.key)?.run);
    /** @type {[string, () => void][]} */
    const keys = [
      ["Backspace", () => press("Backspace")],
      ["Delete", () => press("Delete")],
      ["Ctrl+Backspace", () => press("Backspace", { ctrlKey: true })],
      ["Ctrl+Delete", () => press("Delete", { ctrlKey: true })],
      ["Cmd+Backspace (Mac)", () => mac("Mod-Backspace")(view)],
      ["Cmd+Delete (Mac)", () => mac("Mod-Delete")(view)],
    ];
    // The state the keys start from. A key that changed the source is taken
    // back by putting this state back: an undo or a replacing edit leaves
    // entries in the history that every later transaction pays for, and over
    // the thousands of keys of a sweep that cost grows past any time limit.
    const base = view.state;
    const MARK = /<\/?(persName|placeName|orgName|date|del|add|unclear)[\s/>]/;
    let removals = 0;
    let refusals = 0;
    let silent = 0;
    for (const h of sorted) {
      for (const [name, act] of keys) {
        view.dispatch({ selection: { anchor: h } });
        if (head() !== h) {
          problems.push(`the caret put at ${ctx(h)} moves to ${ctx(head())}`);
          break;
        }
        statusLine.innerText = "";
        act();
        await settle();
        const text = view.state.doc.toString();
        const said = statusLine.innerText;
        const back = name.includes("Backspace");
        const where = `${name} at ${ctx(h)}`;
        if (text !== orig) {
          removals++;
          if (drawn() === drawn0) problems.push(`${where} changes the source and nothing drawn`);
          if (new DOMParser().parseFromString(text, "application/xml").querySelector("parsererror")) problems.push(`${where} leaves a document the parser refuses`);
          view.setState(base);
          continue;
        }
        if (!said) {
          silent++;
          let quiet = !back && h === last;
          if (back && h === first) quiet = true;
          else if (back) {
            const { node, offset } = view.domAtPos(h);
            const line = (node.nodeType === 1 ? /** @type {Element} */ (node) : node.parentElement)?.closest(".cm-line");
            if (line && /\btv-(block-start|page-line)\b/.test(line.className)) {
              const before = document.createRange();
              before.setStart(line, 0);
              before.setEnd(node, offset);
              quiet = before.toString() === "";
            }
          }
          if (!quiet) problems.push(`${where} does nothing and says nothing`);
          continue;
        }
        refusals++;
        if (said.startsWith("Außerhalb") || said.includes("Die Auswahl")) problems.push(`${where} says ${said}`);
        if (said.includes("Vor der Einfügemarke") && !back) problems.push(`${where} speaks of before the caret: ${said}`);
        if (said.includes("Hinter der Einfügemarke") && back) problems.push(`${where} speaks of behind the caret: ${said}`);
        if (said.startsWith("Hier liegt eine Auszeichnung")) {
          const run = back ? /(?:<[^<>]*>|\s)*$/.exec(orig.slice(0, h))?.[0] : /^(?:<[^<>]*>|\s)*/.exec(orig.slice(h))?.[0];
          if (!MARK.test(run ?? "")) problems.push(`${where} speaks of a mark where none stands: ${JSON.stringify(run)}`);
        }
        const arrow = /Pfeiltaste nach (links|rechts)/.exec(said)?.[1];
        if (arrow) {
          view.dispatch({ selection: { anchor: h } });
          const s = spot();
          press(arrow === "links" ? "ArrowLeft" : "ArrowRight");
          if (spot() === s || (arrow === "links" ? head() >= h : head() <= h)) problems.push(`${where} says the arrow key ${arrow} passes, and it does not move on screen`);
        }
      }
    }
    editor.view.destroy();
    host.remove();
    return { problems, places: sorted.length, presses, removals, refusals, silent };
  }, /** @type {const} */ ([doc, layout, span]));

/**
 * A passage of the letter that holds, in this order, hidden white space at a
 * line end ("gleichwertig[?] "), the start of a paragraph, a mark (the test
 * links Herr Reichner), a hyphen at a line end ("an-"), an element the view
 * draws nothing for (an anchor the test adds) and a page break.
 */
const PASSAGE = /** @type {[string, string]} */ (["nur gleichwertig", "die Bedingungen"]);
const SHORT = (await readFile(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8"))
  .replace("Herr Reichner", 'Herr <persName ref="#reichner">Reichner</persName>')
  .replace("Fuchs, der", 'Fuchs,<anchor xml:id="sweep-a1"/> der');
for (const layout of /** @type {const} */ (["lines", "flow"])) {
  test(`TC-SEC-02 short sweep of a passage of the letter in the ${layout} layout by real keys: every arrow press moves the caret on screen, and every deleting key at every place it reaches changes what is drawn or the source stays byte-equal, with true refusals and silence only at the start of a paragraph`, { timeout: 120000 }, async () => {
    const app = await openLetter(browser, server.origin);
    try {
      const { page } = app;
      // Tall enough that the editor draws every line of the document.
      await page.setViewportSize({ width: 1400, height: 12000 });
      const r = await sweep(page, SHORT, layout, PASSAGE);
      assert.deepEqual(r.problems.slice(0, 15), [], `${r.problems.length} problems; ${JSON.stringify({ ...r, problems: undefined })}`);
      assert.ok(r.places > 300 && r.removals > 1000, JSON.stringify({ ...r, problems: r.problems.length }));
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

const DOCUMENTS = /** @type {const} */ ([
  ["the letter", "../editions/szd/data/o_szd.1222.tei.xml"],
  ["its reviewed evidence file", "../evidence/review/o_szd.1222/o_szd.1222.geprueft.tei.xml"],
]);
// The complete sweep takes about a minute and a half per document and layout,
// too long for the suite; it is registered only when run by hand (see the
// header), so that the suite reports no skipped case.
for (const [label, path] of process.env.TEXTVIEW_LONG_SWEEP ? DOCUMENTS : []) {
  for (const layout of /** @type {const} */ (["lines", "flow"])) {
    test(`TC-SEC-02 complete sweep of ${label} in the ${layout} layout: every arrow press moves the caret on screen, and every deleting key at every place it reaches changes what is drawn or the source stays byte-equal, with true refusals and silence only at the ends and the start of a paragraph`, { timeout: 900000 }, async () => {
      const doc = await readFile(new URL(path, import.meta.url), "utf8");
      const app = await openLetter(browser, server.origin);
      try {
        const { page } = app;
        // Tall enough that the editor draws every line of the document.
        await page.setViewportSize({ width: 1400, height: 12000 });
        const r = await sweep(page, doc, layout);
        assert.deepEqual(r.problems.slice(0, 15), [], `${r.problems.length} problems; ${JSON.stringify({ ...r, problems: undefined })}`);
        assert.ok(r.places > 1000 && r.removals > 1000 && r.refusals > 10, JSON.stringify({ ...r, problems: r.problems.length }));
        assert.deepEqual(app.errors, []);
      } finally {
        await app.close();
      }
    });
  }
}

// TC-SEC-02, fifth round: on screen, by real keys.
const FLOW_BREAK = "Zeilenumbruch geschrieben. Im Fließtext ist er nicht zu sehen; die Ansicht „Zeilen“ zeigt ihn als neue Zeile.";
/** The caret head in the editor. @param {import("playwright").Page} page */
const head = async (page) => (await selection(page)).from;

test("TC-SEC-02 a source line end drawn as a space is a space on screen: Backspace behind it joins the words without a message", async () => {
  const app = await openText(probe("<p>eins\n        zwei</p>"));
  try {
    const { page } = app;
    assert.ok((await shownText(page)).includes("eins zwei"), await shownText(page));
    const before = await app.text();
    await caretAt(page, "zwei");
    await page.keyboard.press("Backspace");
    const joined = before.replace("eins\n        zwei", "einszwei");
    await textIs(page, joined);
    assert.equal(await app.text(), joined);
    assert.ok((await shownText(page)).includes("einszwei"));
    assert.equal(await status(page), "");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 behind the end of a page the arrow key brings the caret to the text of the next page, and typing lands there, inside the paragraph", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const before = await app.text();
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    await caretAt(page, "restlos", "restlos".length);
    await page.keyboard.press("ArrowRight");
    const die = before.indexOf("die Bedingungen");
    await page.waitForFunction(async (d) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.selection.main.head === d;
    }, die, { timeout: 5000 }).catch(() => {});
    assert.equal(await head(page), die);
    await page.keyboard.type("X");
    const typed = `${before.slice(0, die)}X${before.slice(die)}`;
    await textIs(page, typed);
    assert.equal(await app.text(), typed);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await head(page), before.indexOf("restlos") + "restlos".length, "two steps back: over the X and over the page");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 an emptied mark stays as a box in its colour with a tooltip; typing fills it with its link kept, Backspace on the empty box removes it, and an empty unlinked mark from the file shows its open spot on the box", async () => {
  const app = await openText(probe('<p>Herr <persName ref="#r">R</persName> hat <placeName></placeName> geschrieben</p>'));
  try {
    const { page } = app;
    const before = await app.text();
    const open = page.locator(".tv-empty.tv-el-placeName");
    assert.equal(await open.count(), 1);
    assert.match(/** @type {string} */ (await open.getAttribute("class")), /tv-open/);
    assert.match(/** @type {string} */ (await open.getAttribute("title")), /placeName/);
    const [border, kind] = await open.evaluate((el) => {
      const probe = Object.assign(document.createElement("i"), { style: "color: var(--kind-place)" });
      el.parentElement?.append(probe);
      const colours = [getComputedStyle(el).borderTopColor, getComputedStyle(probe).color];
      probe.remove();
      return colours;
    });
    assert.equal(border, kind, "an empty place has another colour than a place");
    await caretAt(page, "R</persName>", 1);
    await page.keyboard.press("Backspace");
    const box = page.locator(".tv-empty.tv-el-persName");
    await box.waitFor({ timeout: 5000 });
    const size = await box.boundingBox();
    assert.ok(size && size.width > 4 && size.height > 8, JSON.stringify(size));
    assert.notEqual(await box.evaluate((el) => getComputedStyle(el).borderTopStyle), "none");
    await page.keyboard.type("S");
    const filled = before.replace(">R<", ">S<");
    await textIs(page, filled);
    assert.equal(await app.text(), filled);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    const gone = before.replace('<persName ref="#r">R</persName>', "");
    await textIs(page, gone);
    assert.equal(await app.text(), gone);
    assert.equal(await box.count(), 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 Enter at the start of a line draws an empty line in the lines layout, and in the flowing text the status says that a line break was written and where it is seen", async () => {
  const app = await openText(probe("<p>eins\n        <lb/>zwei</p>"));
  try {
    const { page } = app;
    assert.ok(await pressed(page, "layout-lines"));
    await caretAt(page, "zwei");
    await page.keyboard.press("Enter");
    // innerText joins empty line blocks, so the lines are read from the layout: between "eins" and "zwei" stands one line, and it has height.
    const between = () =>
      page.evaluate(() => {
        const lines = [...document.querySelectorAll(".cm-content .cm-line")];
        const a = lines.findIndex((l) => /** @type {HTMLElement} */ (l).innerText.includes("eins"));
        const b = lines.findIndex((l) => /** @type {HTMLElement} */ (l).innerText.includes("zwei"));
        return lines.slice(a + 1, b).map((l) => Math.round(l.getBoundingClientRect().height));
      });
    await page.waitForFunction(() => document.querySelectorAll(".cm-content .cm-line").length >= 3, null, { timeout: 5000 }).catch(() => {});
    const heights = await between();
    assert.equal(heights.length, 1, JSON.stringify({ heights, source: await app.text() }));
    assert.ok(heights[0] > 8, JSON.stringify(heights));
    await page.keyboard.press("Control+z");
    await press(page, "#layout-flow");
    await page.waitForSelector(".cm-textview-flow");
    const before = await app.text();
    await caretAt(page, "zwei");
    await page.keyboard.press("Enter");
    await statusIs(page, FLOW_BREAK);
    assert.equal(await status(page), FLOW_BREAK);
    assert.notEqual(await app.text(), before);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 cut across a transcription line and paste in the lines layout keeps the line break", async () => {
  const app = await openText(probe("<p>eins zwei\n        <lb/>drei vier</p>"));
  try {
    const { page } = app;
    await selectText(page, "zwei\n        <lb/>drei");
    // Cut as the browser hands it to the editor, with the clipboard of the event.
    const cut = await page.evaluate(() => {
      const data = new DataTransfer();
      /** @type {HTMLElement} */ (document.querySelector(".cm-content")).dispatchEvent(new ClipboardEvent("cut", { clipboardData: data, bubbles: true, cancelable: true }));
      return data.getData("text/plain");
    });
    assert.equal(cut, "zwei\ndrei");
    await caretAt(page, "vier", 4);
    await paste(page, cut);
    await page.waitForFunction(() => /vierzwei\ndrei/.test(/** @type {HTMLElement} */ (document.querySelector(".cm-content")).innerText), null, { timeout: 5000 }).catch(() => {});
    assert.match(await shownText(page), /eins  vierzwei\ndrei/, await shownText(page));
    assert.match(await app.text(), /<p>eins  vierzwei\n\s*<lb\/>drei<\/p>/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// TC-SEC-02, sixth round: on screen, by real keys and a real click.
const BETWEEN = "Nichts geschrieben: Die Auswahl beginnt zwischen Absätzen oder Seiten, vor dem ersten oder hinter dem letzten Text, wo kein Text stehen kann. Einen markierten Seitenumbruch entfernen Rücktaste und Entf.";
const PARAGRAPHS = '<p>\n        <lb/>eins\n      </p>\n      <pb n="2"/>\n      <p>\n        <lb/>zwei\n      </p>';

test("TC-SEC-02 after Enter at the end of a paragraph the caret stands on the new line: typing goes onto it, Backspace removes it, and ArrowDown and a click reach it", async () => {
  const app = await openText(probe(PARAGRAPHS));
  try {
    const { page } = app;
    const before = await app.text();
    const onLine = (/** @type {string} */ c) => before.replace("eins\n", `eins\n        <lb/>${c}\n`);
    await caretAt(page, "eins", 4);
    await page.keyboard.press("Enter");
    await page.keyboard.type("X");
    await textIs(page, onLine("X"));
    assert.equal(await app.text(), onLine("X"), "typed after Enter");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await textIs(page, before);
    assert.equal(await app.text(), before, "Backspace removes the letter and then the line");
    await caretAt(page, "eins", 4);
    await page.keyboard.press("Enter");
    await caretAt(page, "eins", 2);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.type("Y");
    await textIs(page, onLine("Y"));
    assert.equal(await app.text(), onLine("Y"), "typed after ArrowDown");
    await page.keyboard.press("Backspace");
    await caretAt(page, "zwei", 2);
    const point = await page.evaluate(() => {
      const lines = [...document.querySelectorAll(".cm-content .cm-line")];
      const r = lines[lines.findIndex((l) => /** @type {HTMLElement} */ (l).innerText.includes("eins")) + 1].getBoundingClientRect();
      return { x: r.left + 30, y: r.top + r.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    await page.keyboard.type("Z");
    await textIs(page, onLine("Z"));
    assert.equal(await app.text(), onLine("Z"), "typed after a click on the new line");
    assert.equal(await status(page), "");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 in a document with CRLF line ends the caret stands right behind what Enter and a paste of several lines wrote, and typing lands there", async () => {
  const app = await openText(Buffer.from(probe(PARAGRAPHS).toString("utf8").replace(/\n/g, "\r\n"), "utf8"));
  try {
    const { page } = app;
    const before = await app.text();
    assert.ok(before.includes("eins\r\n"));
    await caretAt(page, "eins", 2);
    await page.keyboard.press("Enter");
    await page.keyboard.type("Q");
    const entered = before.replace("eins", "ei\r\n        <lb/>Qns");
    await textIs(page, entered);
    assert.equal(await app.text(), entered, "typed after Enter");
    await caretAt(page, "zwei", 2);
    await paste(page, "a\r\nb");
    await page.keyboard.type("R");
    const pasted = entered.replace("zwei", "zwa\r\n        <lb/>bRei");
    await textIs(page, pasted);
    assert.equal(await app.text(), pasted, "typed after a paste of two lines");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SEC-02 typing over a selected page break is refused with the reason, and Backspace on it removes it", async () => {
  const app = await openText(probe(PARAGRAPHS));
  try {
    const { page } = app;
    const before = await app.text();
    await selectText(page, '<pb n="2"/>');
    await page.keyboard.type("X");
    await statusIs(page, BETWEEN);
    assert.equal(await status(page), BETWEEN);
    assert.equal(await app.text(), before);
    await selectText(page, '<pb n="2"/>');
    await page.keyboard.press("Backspace");
    const gone = before.replace('<pb n="2"/>', "");
    await textIs(page, gone);
    assert.equal(await app.text(), gone);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("open spots are drawn in their meaning: no marker characters, the deletion struck through and the insertion raised, both still open; the badge never wraps apart from its word; the text starts with its first page, without a note about the header; the source stays as it is", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    const before = await app.text();
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    for (const layout of ["lines", "flow"]) {
      await press(page, `#layout-${layout}`);
      await page.waitForTimeout(200);
      assert.equal(await page.locator(".tv-head").count(), 0, "no note above the text");
      const first = await page.evaluate(() => {
        const line = document.querySelector(".cm-line");
        return { cls: line?.className, text: line?.textContent };
      });
      assert.match(String(first.cls), /tv-page-line/, "the first drawn line is the first page, no empty line before it");
      assert.equal(first.text, "Seite 1");
      await page.locator(".cm-line", { hasText: "Goetzfried" }).first().scrollIntoViewIfNeeded();
      const drawn = await page.evaluate(() => {
        const del = /** @type {HTMLElement} */ (document.querySelector(".tv-meaning-del"));
        const add = /** @type {HTMLElement} */ (document.querySelector(".tv-meaning-add"));
        const open = (/** @type {HTMLElement} */ el) => /** @type {HTMLElement} */ (el.closest(".tv-open"));
        const lineOf = (/** @type {HTMLElement} */ el) => /** @type {HTMLElement} */ (el.closest(".cm-line")).textContent;
        return {
          del: del.textContent,
          delLine: lineOf(del),
          strike: getComputedStyle(del).textDecorationLine,
          delOpen: getComputedStyle(open(del)).textDecorationStyle,
          add: add.textContent,
          addLine: lineOf(add),
          raised: open(add).getBoundingClientRect().bottom < add.closest(".cm-line").getBoundingClientRect().bottom - 4,
          addOpen: getComputedStyle(open(add)).textDecorationStyle,
          accepted: [...document.querySelectorAll(".tv-el-del, .tv-el-add")].length,
        };
      });
      assert.equal(drawn.del, "amb");
      assert.match(drawn.delLine, /Dr\. Hamb\?/, drawn.delLine);
      assert.match(drawn.strike, /line-through/);
      assert.equal(drawn.delOpen, "dashed", "the deletion is still drawn as open");
      assert.equal(drawn.add, "sende ich selbst");
      assert.match(drawn.addLine, /ich bitte sende ich selbst( nur|$)/, drawn.addLine);
      assert.ok(drawn.raised, "the insertion is raised");
      assert.equal(drawn.addOpen, "dashed", "the insertion is still drawn as open");
      assert.ok(!/~~|[{}]/.test(await shownText(page)), "no marker character is drawn");
    }
    // At every measure the badge stands on the line of the word it follows.
    const apart = await page.evaluate(async () => {
      const content = /** @type {HTMLElement} */ (document.querySelector(".cm-content"));
      const found = [];
      for (let w = 160; w <= 640; w += 2) {
        content.style.maxWidth = `${w}px`;
        await new Promise((r) => requestAnimationFrame(() => r(undefined)));
        for (const badge of document.querySelectorAll(".tv-badge")) {
          // The last character drawn before the badge.
          const walk = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
          walk.currentNode = badge;
          let prev = walk.previousNode();
          while (prev && !prev.textContent?.trim()) prev = walk.previousNode();
          if (!prev?.textContent) continue;
          const range = document.createRange();
          range.setStart(prev, prev.textContent.length - 1);
          range.setEnd(prev, prev.textContent.length);
          const word = range.getBoundingClientRect();
          const b = badge.getClientRects()[0];
          if (b && (b.top + b.bottom) / 2 > word.bottom) found.push(`${w}px: ${prev.textContent}`);
        }
      }
      content.style.maxWidth = "";
      return found;
    });
    assert.deepEqual(apart.slice(0, 5), []);
    // The menu quotes what the text view draws, and the source in the XML view.
    const quote = async () => {
      await selectText(page, "H~~amb~~[?]");
      await page.keyboard.press("Control+.");
      await page.waitForSelector("#actions:not([hidden])");
      const q = await label(page, "#actions-quote");
      await page.keyboard.press("Escape");
      return q;
    };
    assert.equal(await quote(), "„Hamb“");
    await page.click("#view-xml");
    await page.waitForFunction(() => !document.querySelector(".cm-textview"));
    assert.equal(await quote(), "„H~~amb~~[?]“");
    assert.equal(await app.text(), before, "drawing changed the document");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
