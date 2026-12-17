// Saving in place through a stubbed file handle, a CRLF file kept as it is, and
// the pseudonymous editor code that is declared and recorded once. Ported from
// runs of the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { launch, startServer, openFromDisk } from "./harness.mjs";
import { ORIGINAL, checkSelection, doubleClickWord, label, lf, scenario, validate, editorText } from "./scenario.mjs";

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
test("in-place save through a file handle: annotating a person, the changes view, opening and overwriting with unsaved work", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({ colorScheme: "light" }, () => {
      window.__writes = [];
      // Modification time on the stubbed disk; writing advances it like a real file.
      window.__mtime = 1761800000000;
      const handle = {
        name: "o_szd.1222.tei.xml",
        getFile: async () => new File([window.__writes.at(-1) ?? (await (await fetch("data/o_szd.1222.tei.xml")).text())], "o_szd.1222.tei.xml", { lastModified: window.__mtime }),
        createWritable: async () => ({ write: async (t) => window.__writes.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => (window.__mtime += 1000) }),
      };
      window.showOpenFilePicker = async () => [handle];
      window.showSaveFilePicker = async () => handle;
    });
    await openFromDisk(page);
    await page.waitForTimeout(800);
    await checkSelection(check, page, "light");
    await doubleClickWord(page, "Herrn Fuchs", "Fuchs");
    await page.waitForTimeout(300);
    await page.click("#actions [data-action='person']");
    await page.waitForTimeout(1200);
    await page.fill("#mark-ref-query", "Eugen Wolbe");
    await page.click("#mark-ref-search");
    await page.waitForSelector("#mark-ref-authority .result", { timeout: 10000 });
    const gndNames = await page.locator("#mark-ref-authority .result strong").allTextContents();
    check("GND hits are limited to name matches", gndNames.join(" | ") === "Wolber, Eugen | Wolbe, Eugen", gndNames.join(" | "));
    await page.click("#mark-apply");
    check("applying without a choice asks for one", (await label(page, "#mark-status")).startsWith("Bitte einen Treffer wählen"));
    await page.fill("#mark-ref", "1234567");
    check("a valid identifier clears that request", (await label(page, "#mark-status")) === "");
    await page.click("#mark-apply");
    await page.waitForTimeout(300);
    await page.click("#diff-button");
    check("changes view names one replaced line", (await label(page, "#diff-summary")) === "1 Zeile entfernt, 1 hinzugefügt, an 1 Stelle.", await label(page, "#diff-summary"));
    check(
      "changes view shows the old and the annotated line",
      (await page.locator("#diff-body .diff-row[data-kind='del']", { hasText: "Herrn Fuchs" }).count()) === 1 &&
        (await page.locator("#diff-body .diff-row[data-kind='add']", { hasText: 'gnd/1234567">Fuchs</persName>' }).count()) === 1,
    );
    await page.click("#diff-body .link");
    check("a line link closes the view and returns to the text", !(await page.isVisible("#diff-dialog")) && (await page.evaluate(() => document.activeElement?.classList.contains("cm-content"))));
    await page.click("#tei-save");
    await page.waitForTimeout(500);
    const writes = await page.evaluate(() => window.__writes);
    check("in-place save writes once into the opened file", writes.length === 1 && writes[0].includes('gnd/1234567">Fuchs</persName>'));
    {
      const saved = await label(page, "#xml-status");
      check("status confirms the in-place save and names the state", saved.startsWith("Gespeichert in o_szd.1222.tei.xml.") && saved.includes("Stand: In Bearbeitung"), saved);
    }
    await page.click("#diff-button");
    check("after saving the view compares with the saved text", (await label(page, "#diff-summary")) === "Keine Änderungen seit dem Speichern.");
    await page.keyboard.press("Escape");

    // Opening another file with unsaved work asks first, and cancelling keeps the text.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await openFromDisk(page);
    await page.waitForTimeout(200);
    check("opening with unsaved work asks first", (await page.isVisible("#ask-dialog")) && (await label(page, "#ask-title")) === "Ungespeicherte Änderungen");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    check("cancelling keeps the unsaved text", (await label(page, "#save-state")) === "Ungespeicherte Änderungen");

    // The file changes on disk, for instance through a pull, before the next save.
    await page.evaluate(() => (window.__mtime += 60000));
    await page.click("#tei-save");
    await page.waitForTimeout(300);
    check(
      "a file changed on disk asks before it is overwritten",
      (await page.isVisible("#ask-dialog")) && (await label(page, "#ask-title")) === "Datei auf der Festplatte geändert" && (await page.evaluate(() => window.__writes.length)) === 1,
    );
    await page.click("#ask-actions button[value='']");
    await page.waitForTimeout(200);
    check(
      "cancelling writes nothing and keeps the editor text",
      (await page.evaluate(() => window.__writes.length)) === 1 && (await label(page, "#save-state")) === "Ungespeicherte Änderungen" && (await label(page, "#xml-status")).startsWith("Nicht gespeichert"),
    );
    await page.click("#tei-save");
    await page.waitForTimeout(200);
    await page.click("#ask-actions button[value='overwrite']");
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => window.__writes);
    check("overwriting after confirmation writes the editor text", after.length === 2 && after[1].endsWith(" ") && (await label(page, "#save-state")) === "");
    // Saving an unedited text writes nothing (TC-SAV-02), so the next save follows an edit.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("x");
    await page.click("#tei-save");
    await page.waitForTimeout(300);
    check("the next save writes without asking again", (await page.evaluate(() => window.__writes.length)) === 3 && !(await page.isVisible("#ask-dialog")), `${await page.evaluate(() => window.__writes.length)} writes: ${await label(page, "#xml-status")}`);
    // Another program writes other bytes and keeps the modification time, as a copy that keeps timestamps does.
    await page.evaluate(() => window.__writes.push(`${window.__writes.at(-1)}<!-- elsewhere -->`));
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("y");
    await page.click("#tei-save");
    await page.waitForTimeout(300);
    check(
      "other bytes on disk under the same modification time ask before they are overwritten",
      (await page.isVisible("#ask-dialog")) && (await label(page, "#ask-title")) === "Datei auf der Festplatte geändert" && (await page.evaluate(() => window.__writes.length)) === 4,
    );
    await page.click("#ask-actions button[value='']");
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    check("no horizontal scroll at 390px", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    check("no console errors (in-place run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("a file with CRLF line endings keeps them when saved", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({}, () => {
      window.__writes = [];
      const handle = {
        name: "crlf.tei.xml",
        getFile: async () => {
          const text = (await (await fetch("data/o_szd.1222.tei.xml")).text()).replace(/\r?\n/g, "\r\n");
          return new File([window.__writes.at(-1) ?? text], "crlf.tei.xml", { lastModified: 1761800000000 + window.__writes.length });
        },
        createWritable: async () => ({ write: async (t) => window.__writes.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => {} }),
      };
      window.showOpenFilePicker = async () => [handle];
      window.showSaveFilePicker = async () => handle;
    });
    await openFromDisk(page);
    await page.waitForTimeout(800);
    // Saving an unedited file writes nothing (TC-SAV-02), so the file is saved with one typed space.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.click("#tei-save");
    await page.waitForTimeout(500);
    const [written] = await page.evaluate(() => window.__writes);
    const crlf = `${ORIGINAL.replace(/\r?\n/g, "\r\n")} `;
    check("a CRLF file is saved with its edit and every line ending as it was", written === crlf, `${written?.length} vs ${crlf.length}`);
    check("no console errors (CRLF run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("a pseudonymous editor code is declared and the day's work recorded once, everything else of the file stays", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({}, () => {
      // This person has not declined a code, so the first save asks for one.
      sessionStorage.removeItem("teicrafter-szd:pseudonym-declined");
      window.__writes = [];
      const handle = {
        name: "o_szd.1222.tei.xml",
        getFile: async () => new File([window.__writes.at(-1) ?? (await (await fetch("data/o_szd.1222.tei.xml")).text())], "o_szd.1222.tei.xml", { lastModified: 1761800000000 + window.__writes.length }),
        createWritable: async () => ({ write: async (t) => window.__writes.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => {} }),
      };
      window.showOpenFilePicker = async () => [handle];
    });
    check("without a code the header shows no code", await page.isHidden("#editor-button"));
    await openFromDisk(page);
    await page.waitForTimeout(800);
    // Saving an unedited file writes nothing and records no work (TC-SAV-02), so the day's work is one typed space.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.click("#tei-save");
    check(
      "the first save asks for the code and offers to save without one",
      (await page.isVisible("#editor-dialog")) && (await label(page, "#editor-without")) === "Ohne Kürzel speichern" && (await label(page, "#editor-set")) === "Übernehmen und speichern",
    );
    await page.fill("#editor-code", "Max Mustermann");
    await page.click("#editor-set");
    check("a code with a space is refused", (await page.isVisible("#editor-dialog")) && (await label(page, "#editor-error")).length > 0 && (await page.evaluate(() => window.__writes.length)) === 0);
    await page.fill("#editor-code", "E01");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    check("the code is shown in the header", (await label(page, "#editor-label")) === "E01" && (await page.getAttribute("#editor-button", "aria-label")) === "Kürzel E01");
    await page.click("#tei-save");
    await page.waitForTimeout(500);
    const saved = (await page.evaluate(() => window.__writes)).map(lf);
    const first = saved[0] ?? "";
    const original = `${lf(ORIGINAL)} `;
    const declared = '<respStmt xml:id="editor-E01"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>E01</name></respStmt>';
    const recorded = /<change when="\d{4}-\d{2}-\d{2}" who="#editor-E01">Bearbeitet im teiCrafter SZD\.<\/change>/;
    check("saving declares the pseudonym in titleStmt and records the day in revisionDesc", first.includes(declared) && recorded.test(first), (await label(page, "#xml-status")));
    // The expected file is the original with exactly these two edits.
    const { declarationEdits } = await import("../../docs/core/js/proposals.js");
    const { workChangeEdits } = await import("../../docs/core/js/state.js");
    const date = /<change when="([^"]+)" who="#editor-E01"/.exec(first)?.[1] ?? "";
    let expected = original;
    const edits = [...declarationEdits(original, [{ id: "editor-E01", xml: declared }]).edits, ...workChangeEdits(original, { date, who: "editor-E01", note: "Bearbeitet im teiCrafter SZD." }).edits].sort((x, y) => y.from - x.from);
    for (const e of edits) expected = `${expected.slice(0, e.from)}${e.insert}${expected.slice(e.to)}`;
    check("nothing else of the file changes", first === expected);
    check("a second save of the unchanged text writes nothing, and the editor holds the text first saved", saved.length === 1 && (await editorText(page)) === first, `${saved.length} writes: ${await label(page, "#xml-status")}`);
    check("the saved file stays valid against TEI All", (await validate(page)) === "TEI-konform");
    check("no console errors (pseudonym run)", errors.length === 0, errors.slice(0, 3).join(" | "));
    await page.context().close();
  });
});
