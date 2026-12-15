// The text view: the same document with the markup hidden. Annotating in it,
// undo across the switch, refused edits that cut markup, the card of a marked
// passage, Enter as a new line, the layout by <lb/>, CRLF, a malformed
// document, and the place, organisation and date actions. Saved bytes are
// compared with the original plus exactly the expected edits. Ported from the
// text view run of the single script that held the browser checks before; each check keeps its name from there.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, openLetter, startServer, status } from "./harness.mjs";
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
      await page.click("#tei-open");
      await page.waitForTimeout(700);
    };
    const lastWrite = () => page.evaluate(() => window.__writes.at(-1)?.data ?? "");

    check("the XML view opens first", (await pressed(page, "view-xml")) && !(await pressed(page, "view-text")) && (await page.locator(".cm-textview").count()) === 0);
    check("the view switch explains both views", (await page.getAttribute("#view-switch", "data-tip")).startsWith("XML zeigt den TEI-Quelltext"));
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
      "asking for the menu there explains it calmly in the words of the text view",
      (await label(page, "#xml-status")).startsWith("Die Auswahl reicht über einen Absatz oder eine Auszeichnung hinaus.") && (await page.getAttribute("#xml-status", "data-state")) === "",
      await label(page, "#xml-status"),
    );
    check("the refused menu takes the next letter with its actions disabled", (await page.isVisible("#actions")) && (await page.locator("#actions [data-action='person']").isDisabled()));
    await page.keyboard.press("p");
    await page.keyboard.press("Escape");

    // Annotating a person in the text view writes the same markup as in XML.
    await doubleClickWord(page, "Herr Reichner", "Reichner");
    await page.keyboard.press("Control+.");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#register-results .result", { timeout: 20000 });
    await page.locator("#register-results .result", { hasText: "SZDPER.2188" }).click();
    await page.click("#person-apply");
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
    await caretAt(page, person, 5);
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
    check("the place dialog previews a placeName without reference", (await label(page, "#place-preview")) === "<placeName>Nizza</placeName>" && (await page.isVisible("#place-unlinked")));
    await page.click("#place-apply");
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
    await page.click("#place-search");
    await page.waitForSelector("#place-results .result", { timeout: 10000 });
    await page.locator("#place-results .result", { hasText: "4005728-8" }).click();
    check("a GND place fills the preview with its GeoNames link", (await label(page, "#place-preview")) === '<placeName ref="http://d-nb.info/gnd/4005728-8 http://www.geonames.org/2950159">Berlin</placeName>');
    await page.click("#place-apply");
    await page.waitForTimeout(300);

    // An organisation from the SZD index is referenced by the GND of its entry.
    await selectText(page, "Viking Press", 0, "Viking Press".length);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("g");
    await page.waitForSelector("#register-results .result", { timeout: 5000 });
    check(
      "the organisation dialog offers the index entry first",
      (await label(page, "#person-kind")) === "Organisation" && (await page.locator("#register-results .result").first().textContent()).includes("SZDORG.61"),
      await page.locator("#register-results .result").first().textContent(),
    );
    await page.locator("#register-results .result").first().click();
    check("its preview uses the GND of the entry", (await label(page, "#person-preview")) === '<orgName ref="http://d-nb.info/gnd/10102943-3">Viking Press</orgName>', await label(page, "#person-preview"));
    await page.click("#person-apply");
    await page.waitForTimeout(300);

    // A name broken across lines becomes one element holding the <lb/>, here
    // marked without a reference, which leaves it an open spot.
    const brokenFrom = ORIGINAL.indexOf("H~~amb~~[?]");
    await selectText(page, "H~~amb~~[?]", 0, ORIGINAL.indexOf("Goetzfried") + "Goetzfried".length - brokenFrom);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("p");
    await page.waitForTimeout(300);
    check("a selection across a line break opens the person dialog with the plain name", (await label(page, "#person-text")) === "Hamb Goetzfried", await label(page, "#person-text"));
    await page.click("#person-unlinked");
    await page.waitForTimeout(300);
    check("the broken name is marked as one person without reference", (await page.locator(".tv-el-persName", { hasText: "Goetzfried" }).count()) >= 1);

    // A date with words around it is trimmed to the date and given an ISO value.
    await selectText(page, "Nizza</placeName>, den 4.Januar 1935.", "Nizza</placeName>, ".length, "den 4.Januar 1935.".length);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("d");
    await page.waitForTimeout(300);
    check(
      "the date dialog proposes the ISO value and the trimmed date part",
      (await page.inputValue("#date-when")) === "1935-01-04" && (await page.isChecked("#date-trim")) && (await label(page, "#date-part")) === "4.Januar 1935" && (await label(page, "#date-preview")) === '<date when="1935-01-04">4.Januar 1935</date>',
      await label(page, "#date-preview"),
    );
    await page.fill("#date-when", "1935-13");
    await page.click("#date-apply");
    check("an invalid date is not written", (await page.isVisible("#date-dialog")) && (await label(page, "#date-status")).includes("kein Datum"));
    await page.fill("#date-when", "1935-01-04");
    await page.click("#date-apply");
    await page.waitForTimeout(300);
    // An incomplete date is completed from the letter's date and marked inferred.
    await selectText(page, "am 10. mit", 3, 3);
    await page.keyboard.press("Control+.");
    await page.keyboard.press("d");
    await page.waitForTimeout(300);
    check(
      "„10.“ is proposed from the letter date as inferred",
      (await page.inputValue("#date-when")) === "1935-01-10" && (await page.isChecked("#date-cert")) && (await label(page, "#date-preview")) === '<date when="1935-01-10" cert="low">10.</date>',
      await label(page, "#date-preview"),
    );
    await page.click("#date-apply");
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
    await page.click("#layout-lines");
    await openFile("a");
    check("a letter with <lb/> still opens in lines", await pressed(page, "layout-lines"));
    await page.click("#layout-flow");
    await openFile("a");
    check("the chosen layout is remembered for documents with <lb/>", await pressed(page, "layout-flow"));
    await page.click("#layout-lines");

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
      const { EditorView } = await import("./vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.sliceDoc() === e;
    }, expected, { timeout: 5000 })
    .catch(() => {});

test("TC-SEC-02 a control character pasted into the text view is refused with its code point and place: the status says so and the document stays as it was", async () => {
  const app = await openLetter(browser, server.origin);
  try {
    const { page } = app;
    await page.click("#view-text");
    await page.waitForSelector(".cm-textview");
    // A line further down, so the editor has scrolled before the paste.
    await caretAt(page, "Lesung durch den Geist");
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

test("TC-SEC-02 Backspace behind an element the view draws nothing for and beside a comment is refused with what stands there, and nothing changes", async () => {
  for (const [body, message] of [
    ['<p>abc<anchor xml:id="a1"/>def</p>', "Nichts gelöscht: Dabei ginge das Element <anchor> verloren, das die Textansicht nicht zeigt. Die XML-Ansicht zeigt es."],
    ["<p>abc<!-- note -->def</p>", `Nichts gelöscht: Vor der Einfügemarke steht ein Kommentar, den die Textansicht nicht zeigt. Die Pfeiltaste nach links geht darüber hinweg.${SOURCE_NOTE}`],
  ]) {
    const app = await openText(probe(body));
    try {
      const { page } = app;
      const before = await app.text();
      await caretAt(page, "def");
      await page.keyboard.press("Backspace");
      await statusIs(page, message);
      assert.equal(await status(page), message);
      assert.equal(await app.text(), before);
      // The arrow key passes it, and Backspace then removes the visible c.
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Backspace");
      const at = before.indexOf("abc") + 2;
      await textIs(page, before.slice(0, at) + before.slice(at + 1));
      assert.equal(await app.text(), before.slice(0, at) + before.slice(at + 1));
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
      const { EditorView } = await import("./vendor/codemirror/codemirror.js");
      return EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor")))?.state.selection.main.head === f;
    }, first, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(await selection(page), { from: first, to: first }, "the caret after Ctrl+Home");
    await page.keyboard.press("Control+End");
    await page.waitForFunction(async (l) => {
      const { EditorView } = await import("./vendor/codemirror/codemirror.js");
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
