// The start without a document and the download path of the editing task, as a
// browser without the File System Access API takes it: annotating persons from
// the index and by hand, validating, the changes view and saving by download.
// Ported from the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch, started, startServer } from "./harness.mjs";
import { ORIGINAL, REICHNER_URL, checkSelection, docStateText, doubleClickWord, editorText, label, scenario, unsavedDot } from "./scenario.mjs";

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

test("the editor starts without a document and offers to open one; Ctrl+S saves nothing before one is open", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, newContext, baseUrl }) => {
    const ctx = await newContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    let downloads = 0;
    page.on("download", () => downloads++);
    await page.goto(baseUrl);
    await started(page);
    await page.waitForTimeout(1500);
    check("the editor starts without a document and offers to open one", (await page.isVisible("#start")) && (await page.isVisible("#start-open")) && (await page.isVisible("#start-docs")));
    check("nothing that acts on a document is shown before one is open", !(await page.isVisible("#workspace")) && !(await page.isVisible("#tei-save")) && !(await page.isVisible("#doc-state")));
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(500);
    check("Ctrl+S saves nothing before a document is open", downloads === 0);
    await page.click("#start-docs");
    check("the start offers the document list", await page.isVisible("#docs-dialog"));
    await page.keyboard.press("Escape");
    await page.goto(new URL("?doc=../index.html", baseUrl).href);
    await page.waitForTimeout(800);
    check("?doc= outside data/ is ignored and the start stays empty", await page.isVisible("#start"));
    check("no console errors (empty start)", errors.length === 0, errors.slice(0, 3).join(" | "));
    await ctx.close();
  });
});

test("download path without the File System Access API: annotating persons, validating, the changes view and saving by download", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({ colorScheme: "dark" }, () => {
      delete window.showOpenFilePicker;
      delete window.showSaveFilePicker;
    });
    check("line numbers shown", (await page.locator(".cm-lineNumbers .cm-gutterElement").count()) > 20);
    check("page fits the viewport", (await page.evaluate(() => document.documentElement.scrollHeight)) <= 900);
    check("long lines wrap by default", (await page.getAttribute("#wrap-toggle", "aria-pressed")) === "true");
    check("no unsaved mark at start", (await label(page, "#save-state")) === "");
    const caretLine = await page.locator(".cm-activeLine").textContent();
    check("caret starts at the first page break", caretLine.trim().startsWith("<pb "), caretLine.trim());
    check("working state names the open spots", (await docStateText(page)) === "In Bearbeitung | 7 offene Stellen", await docStateText(page));
    check("action menu hidden without selection", await page.isHidden("#actions"));
    check("open spots counted", /^\d+ offene Stellen?$/.test(await label(page, "#work-label")), await label(page, "#work-label"));
    const rowHeight = async (sel) => (await page.locator(sel).first().boundingBox()).height;
    check("text toolbar on one row at half width", (await rowHeight(".pane-text .toolbar")) < 50);
    check("facsimile toolbar on one row at half width", (await rowHeight(".pane-image .toolbar")) < 50);
    check("viewer's own buttons replaced", (await page.locator("#viewer [title='Zoom in']").count()) === 0);
    check("image source hidden at start", await page.isHidden("#iiif-url"));
    await page.click("#source-toggle");
    check("image source opens on demand", await page.isVisible("#iiif-url"));
    await page.click("#source-toggle");
    check("image source closes again", await page.isHidden("#iiif-url"));
    await checkSelection(check, page, "dark");

    await doubleClickWord(page, "Herr Reichner", "Reichner");
    await page.waitForTimeout(300);
    check("action menu appears at the selection", await page.isVisible("#actions"));
    check("a capitalised name without markers suggests Person", (await page.locator("#actions [data-action='person'][data-suggested]").count()) === 1);
    await page.click("#actions [data-action='person']");
    await page.waitForSelector("#mark-ref-registers .result", { timeout: 20000 });
    check("dialog opens with the selection as query", (await page.inputValue("#mark-ref-query")) === "Reichner");
    const hit = page.locator("#mark-ref-registers .result", { hasText: "SZDPER.2188" });
    check("person index lists the publisher with his GND", (await hit.count()) === 1 && (await hit.textContent()).includes("116402873"));
    await page.click("#mark-ref-search");
    await page.waitForSelector("#mark-ref-authority .result", { timeout: 20000 });
    check("GND search on request lists him too", (await page.locator("#mark-ref-authority .result", { hasText: "116402873" }).count()) === 1);
    await hit.click();
    check("preview shows the index reference", (await label(page, "#mark-preview")) === '<persName ref="#SZDPER.2188">Reichner</persName>');
    await page.click("#mark-apply");
    await page.waitForTimeout(600);
    check("still well-formed", (await label(page, "#wf-label")) === "Wohlgeformt");

    // Keyboard path: Ctrl+. opens the menu with focus, Enter takes Person.
    await doubleClickWord(page, "Herr Relgis", "Relgis");
    await page.keyboard.press("Control+.");
    check("Ctrl+. focuses the menu", await page.evaluate(() => document.activeElement?.dataset.action === "person"));
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    await page.fill("#mark-ref", "1057079499");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    check("manual GND id applied in the holdings' form", (await page.locator(".cm-line", { hasText: 'http://d-nb.info/gnd/1057079499">Relgis</persName>' }).count()) === 1);

    // A form of address in the selection is ignored by the search.
    await doubleClickWord(page, "Liebe Frau Meingast", "Frau");
    await page.keyboard.press("Shift+Control+ArrowRight");
    await page.waitForTimeout(300);
    await page.click("#actions [data-action='person']");
    await page.waitForSelector("#mark-ref-registers .result", { timeout: 20000 });
    check("'Frau' is dropped from the query", (await page.inputValue("#mark-ref-query")) === "Meingast");
    check("the addressee is the first index hit", (await page.locator("#mark-ref-registers .result").first().textContent()).includes("SZDPER.1575"));
    await page.click("#mark-cancel");

    await page.evaluate(() => (window.__maxStall = 0));
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("valid-label").textContent !== "Prüfe …", null, { timeout: 60000 });
    check("valid against TEI All", (await label(page, "#valid-label")) === "TEI-konform", await label(page, "#xml-status"));
    {
      const stall = Math.round(await page.evaluate(() => window.__maxStall));
      check("the first validation of the session leaves the editor responsive", stall < 500, `${stall} ms longest stall`);
    }
    check("a valid result names the fallback schema", (await label(page, "#xml-status")).includes("Rückfallschema"), await label(page, "#xml-status"));
    check("annotations mark the document unsaved", (await label(page, "#save-state")) === "Ungespeicherte Änderungen");
    check("the save button carries the unsaved dot", await unsavedDot(page));
    await page.click("#diff-button");
    check(
      "changes view lists the two annotated lines as replaced",
      (await page.locator("#diff-body .diff-row[data-kind='del']").count()) === 2 &&
        (await page.locator("#diff-body .diff-row[data-kind='add']", { hasText: "SZDPER.2188" }).count()) === 1 &&
        (await page.locator("#diff-body .diff-row[data-kind='add']", { hasText: "gnd/1057079499" }).count()) === 1,
      await label(page, "#diff-summary"),
    );
    await page.keyboard.press("Escape");
    check("Escape closes the changes view", !(await page.isVisible("#diff-dialog")));

    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#tei-save")]);
    const saved = readFileSync(await download.path(), "utf8");
    const expected = ORIGINAL.replace("Herr Reichner", 'Herr <persName ref="#SZDPER.2188">Reichner</persName>').replace(
      "Herr Relgis",
      'Herr <persName ref="http://d-nb.info/gnd/1057079499">Relgis</persName>',
    );
    check("saved file is the original plus exactly the two annotations", saved === expected);
    // The browser may still ask where to put the download or cancel it, so the
    // text stays unsaved and says why.
    check(
      "a download keeps the unsaved dot and says arrival is not confirmed",
      (await label(page, "#save-state")) === "Als Download übergeben, Ankunft nicht bestätigt" &&
        (await unsavedDot(page)) &&
        (await label(page, "#xml-status")).startsWith("o_szd.1222.tei.xml wurde dem Browser als Download übergeben."),
      await label(page, "#save-state"),
    );
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.waitForTimeout(400);
    check("an edit after validating asks to validate again", (await label(page, "#valid-label")) === "Neu validieren");
    check("an edit after a download is unsaved work again", (await label(page, "#save-state")) === "Ungespeicherte Änderungen");
    const [again] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
    check("Ctrl+S saves", (await again.suggestedFilename()) === "o_szd.1222.tei.xml" && (await label(page, "#save-state")) === "Als Download übergeben, Ankunft nicht bestätigt");
    await page.keyboard.press("Backspace");

    // The menu checks the selection again when an action runs, since it may
    // have changed after the menu opened.
    await doubleClickWord(page, "Liebe Frau Meingast", "Meingast");
    await page.keyboard.press("Control+.");
    const beforeMenu = await editorText(page);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(document.querySelector(".cm-editor"));
      const { head } = view.state.selection.main;
      // Back into the line above, so the selection takes in the opening <p>;
      // an <lb/> alone may be spanned.
      view.dispatch({ selection: { anchor: view.state.doc.line(view.state.doc.lineAt(head).number - 1).from, head } });
    });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    check(
      "an action on a selection that gained markup is refused",
      !(await page.isVisible("#mark-dialog")) && (await editorText(page)) === beforeMenu && (await label(page, "#xml-status")).startsWith("Diese Edition lässt in einer Auszeichnung nur Text und die Elemente <lb> zu"),
      await label(page, "#xml-status"),
    );

    // A second question while one is open is answered as dismissed and leaves the first in place.
    const second = await page.evaluate(async () => {
      const { ask } = await import("./core/js/ui.js");
      ask({ title: "Erste Frage", text: "", choices: [{ value: "", label: "Abbrechen" }] });
      // Bounded, so a second question that never resolves fails instead of hanging the run.
      const answer = await Promise.race([ask({ title: "Zweite Frage", text: "", choices: [{ value: "x", label: "X" }] }), new Promise((resolve) => setTimeout(() => resolve("pending"), 1000))]);
      const title = document.getElementById("ask-title").textContent;
      document.getElementById("ask-dialog").close();
      return { answer, title };
    });
    check("ask is not reentrant", second.answer === "" && second.title === "Erste Frage", JSON.stringify(second));

    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("<pers");
    await page.waitForTimeout(600);
    check("autocomplete offers persName", (await page.locator(".cm-tooltip-autocomplete", { hasText: "persName" }).count()) === 1);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    check("malformed text underlined", (await page.locator(".cm-lintRange-error").count()) >= 1);
    check("check button names the error line", (await label(page, "#wf-label")).startsWith("Fehler Zeile"));
    for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");

    const before = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".cm-editor")).fontSize));
    await page.click("#size-button");
    await page.click("#zoom-in");
    const after = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".cm-editor")).fontSize));
    check("code zoom enlarges the code", after > before);

    const box = await page.locator("#splitter").boundingBox();
    await page.mouse.move(box.x + 2, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(1435, box.y + 200, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    check("dragging the split to the edge hides the facsimile", !(await page.isVisible("#image-pane")) && (await page.isVisible("#facs-show")));
    await page.click("#facs-show");
    check("edge button brings it back", await page.isVisible("#image-pane"));

    // The fallback file input is cleared after each choice, so choosing the same file again opens it again.

    await page.setInputFiles("#tei-file", fileURLToPath(REICHNER_URL));
    await page.waitForFunction(() => document.getElementById("doc-meta").textContent.startsWith("o_szd.1750.tei.xml"), null, { timeout: 10000 });
    check("the file input is cleared after opening", (await page.inputValue("#tei-file")) === "");
    check("no console errors (download run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});
