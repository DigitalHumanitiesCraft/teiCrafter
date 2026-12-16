// Data safety: saving while another document is chosen, undo across a switch,
// the order of permission, comparison and write, a failing write, encodings,
// line endings and open work without an encoding rule. Stubbed file handles
// serve the files and log every disk access. Ported from the data safety run of
// the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { launch, startServer, openFromDisk } from "./harness.mjs";
import { ALL_DOCS, ORIGINAL, REICHNER, REICHNER_TEXT, bareLf, chooseDocument, docStateText, editorText, label, paste, scenario, validate } from "./scenario.mjs";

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
test("saving while another document is chosen, undo across a switch, permission and overwrite order, a failing write, encodings, line endings and open work without a rule", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const raw = readFileSync(new URL(`../editions/szd/${REICHNER.path}`, import.meta.url), "utf8");
    const approved = REICHNER_TEXT.replace(/\n([ \t]*)<\/teiHeader>/, (_, indent) =>
      `\n${indent}  <revisionDesc status="approved">\n${indent}    <change when="2026-10-01" status="approved">ok</change>\n${indent}  </revisionDesc>\n${indent}</teiHeader>`,
    );
    // CRLF throughout except the first five breaks, and a bare & that the parser reports.
    const lines = ORIGINAL.split("\n");
    const badLine = lines.findIndex((l) => l.includes("Herr Reichner"));
    lines[badLine] = lines[badLine].replace("Herr Reichner", "Herr & Reichner");
    const mixed = lines.map((l, i) => (i === lines.length - 1 ? l : `${l}${i < 5 ? "\n" : "\r\n"}`)).join("");
    const files = {
      a: { name: "A.tei.xml", text: ORIGINAL },
      bom: { name: "bom.tei.xml", bytes: [0xef, 0xbb, 0xbf, ...Buffer.from(raw, "utf8")] },
      latin: { name: "latin.tei.xml", bytes: [...Buffer.from(ORIGINAL, "latin1")] },
      approved: { name: "approved.tei.xml", text: approved },
      broken: { name: "kaputt.tei.xml", text: ORIGINAL.replace("</TEI>", "") },
      crlf: { name: "crlf.tei.xml", text: REICHNER_TEXT.replace(/\n/g, "\r\n") },
      mixed: { name: "mixed.tei.xml", text: mixed },
    };
    const { page, errors } = await open(
      { colorScheme: "dark" },
      (served) => {
        Object.assign(window, { __writes: [], __log: [], __mtime: 1761800000000, __next: "a", __hold: false, __changeOnCreate: false, __failWrite: false, __granted: false });
        const make = (key) => ({
          name: served[key].name,
          queryPermission: async () => (window.__log.push("query"), window.__granted ? "granted" : "prompt"),
          requestPermission: async () => (window.__log.push("request"), (window.__granted = true), "granted"),
          getFile: async () => {
            window.__log.push("getFile");
            const f = served[key];
            const last = window.__writes.filter((w) => w.key === key).at(-1);
            return new File([last ? last.data : f.bytes ? new Uint8Array(f.bytes) : f.text], f.name, { lastModified: window.__mtime });
          },
          createWritable: async () => {
            window.__log.push("create");
            if (window.__hold) await new Promise((resolve) => (window.__release = resolve));
            // Another program writes the file while the stream is being opened.
            if (window.__changeOnCreate) {
              window.__changeOnCreate = false;
              window.__mtime += 5000;
            }
            return {
              write: async (data) => {
                if (window.__failWrite) throw new Error("Datenträger voll");
                window.__writes.push({ key, data: typeof data === "string" ? data : new TextDecoder("utf-8", { ignoreBOM: true }).decode(data) });
              },
              close: async () => (window.__log.push("close"), (window.__mtime += 1000)),
              abort: async () => window.__log.push("abort"),
            };
          },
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
      await page.waitForTimeout(600);
    };
    const writes = () => page.evaluate(() => window.__writes);

    // A save waiting for the disk keeps its document: choosing another one is refused.
    await openFile("a");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.evaluate(() => Object.assign(window, { __hold: true, __log: [] }));
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(200);
    await chooseDocument(page, "o_szd.1750");
    await page.waitForTimeout(300);
    check(
      "choosing a document while saving is refused",
      !(await page.isVisible("#ask-dialog")) && (await label(page, "#doc-meta")).startsWith("A.tei.xml") && (await label(page, "#xml-status")).startsWith("A.tei.xml wird gerade gespeichert"),
      await label(page, "#xml-status"),
    );
    await page.evaluate(() => {
      window.__hold = false;
      window.__release();
    });
    await page.waitForTimeout(400);
    const first = await writes();
    check(
      "the held save completes into its own file",
      first.length === 1 && first[0].key === "a" && first[0].data === `${ORIGINAL} ` && (await label(page, "#xml-status")).startsWith("Gespeichert in A.tei.xml.") && (await label(page, "#save-state")) === "",
      await label(page, "#xml-status"),
    );
    const log = await page.evaluate(() => window.__log);
    check("permission comes before the disk comparison, which comes before writing", log.slice(0, 5).join(",") === "query,request,getFile,create,getFile", log.join(","));

    // Undo after switching documents cannot bring back the previous document.
    await chooseDocument(page, "o_szd.1750");
    await page.waitForFunction(() => document.getElementById("doc-meta").textContent.startsWith("o_szd.1750"), null, { timeout: 10000 });
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check("undo after a switch keeps the new document", (await editorText(page)) === raw && (await label(page, "#save-state")) === "" && (await label(page, "#doc-title")) === REICHNER.title.replace(/, SZ-\S+$/, ""));
    await page.keyboard.type("x");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check("undo still works within the new document", (await editorText(page)) === raw && (await label(page, "#save-state")) === "");

    // The file changes while the stream is opened: nothing is written, and the user is asked.
    await openFile("a");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.evaluate(() => Object.assign(window, { __changeOnCreate: true, __log: [] }));
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    check(
      "a change between comparison and writing aborts the stream and asks",
      (await page.isVisible("#ask-dialog")) && (await label(page, "#ask-title")) === "Datei auf der Festplatte geändert" && (await page.evaluate(() => window.__log.includes("abort"))) && (await writes()).length === 1,
      (await page.evaluate(() => window.__log)).join(","),
    );
    await page.click("#ask-actions button[value='overwrite']");
    await page.waitForTimeout(400);
    check("overwriting then writes the editor text", (await writes()).length === 2 && (await label(page, "#save-state")) === "");

    // A failing write aborts the stream and keeps the work unsaved.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.evaluate(() => Object.assign(window, { __failWrite: true, __log: [] }));
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    check(
      "a failing write aborts the stream and keeps the text unsaved",
      (await page.evaluate(() => window.__log.includes("abort"))) && (await label(page, "#xml-status")) === "Nicht gespeichert: Datenträger voll. Der Text im Editor ist erhalten und gilt als ungespeichert." && (await label(page, "#save-state")) === "Ungespeicherte Änderungen",
      await label(page, "#xml-status"),
    );
    await page.evaluate(() => (window.__failWrite = false));
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);

    // A byte order mark is kept and only UTF-8 opens.
    await openFile("bom");
    // Saving an unedited file writes nothing (TC-SAV-02), so the file is saved with one typed space.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    const bomWrite = (await writes()).at(-1);
    check("a file with a byte order mark is saved byte-exact", bomWrite.key === "bom" && bomWrite.data === `﻿${raw} ` && (await editorText(page)) === `${raw} `, `last write of ${bomWrite.key}: ${await label(page, "#xml-status")}`);
    await openFile("latin");
    check(
      "a file that is not UTF-8 is refused and the open document stays",
      (await label(page, "#xml-status")).startsWith("Nicht geöffnet: latin.tei.xml ist kein gültiges UTF-8") && (await label(page, "#doc-meta")).startsWith("bom.tei.xml"),
      await label(page, "#xml-status"),
    );

    // Title and state of an accepted document do not survive a malformed one.
    await openFile("approved");
    check("the approved fixture opens as accepted", (await docStateText(page)) === "Abgenommen", await docStateText(page));
    await openFile("broken");
    check(
      "a malformed document after an accepted one shows its own name and state",
      (await label(page, "#doc-title")) === "kaputt.tei.xml" && (await docStateText(page)) === "In Bearbeitung | nicht wohlgeformt",
      `${await label(page, "#doc-title")}, ${await docStateText(page)}`,
    );
    check(
      "nor does the facsimile of the previous document",
      (await page.inputValue("#iiif-url")) === "" && (await label(page, "#page-label")) === "" && (await page.isDisabled("#page-next")),
      await label(page, "#page-label"),
    );

    // CRLF: acceptance and a multi-line paste insert CRLF, never a bare LF.
    await openFile("crlf");
    check("the CRLF letter is valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));
    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("valid-label").textContent === "TEI-konform", null, { timeout: 60000 }).catch(() => {});
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    const acceptedWrite = (await writes()).at(-1)?.data ?? "";
    check(
      "a save right after acceptance keeps it, in CRLF",
      bareLf(acceptedWrite) === 0 && acceptedWrite.includes('<revisionDesc status="approved">\r\n'),
      `${bareLf(acceptedWrite)} bare LF`,
    );
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await paste(page, "\neins\nzwei\ndrei");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    const crlfWrite = (await writes()).at(-1)?.data ?? "";
    check(
      "a save after a later edit withdraws the acceptance and keeps CRLF throughout",
      bareLf(crlfWrite) === 0 &&
        crlfWrite.includes('<revisionDesc status="draft">\r\n') &&
        crlfWrite.endsWith("\r\neins\r\nzwei\r\ndrei") &&
        (await label(page, "#xml-status")).includes("Die Abnahme wurde zurückgenommen"),
      `${bareLf(crlfWrite)} bare LF, ${await label(page, "#xml-status")}`,
    );

    // Mixed line endings: named on opening, error lines counted as the parser counts them, saved unchanged.
    await openFile("mixed");
    check("mixed line endings are named on opening", (await label(page, "#xml-status")).startsWith("mixed.tei.xml mischt Zeilenenden: "), await label(page, "#xml-status"));
    check("the error line is the parser's line", (await label(page, "#wf-label")) === `Fehler Zeile ${badLine + 1}`, await label(page, "#wf-label"));
    await page.click("#check-button");
    await page.waitForTimeout(200);
    check("the error jump lands on that line", (await page.locator(".cm-activeLine").textContent()).includes("Herr & Reichner"), await page.locator(".cm-activeLine").textContent());
    // Saving an unedited file writes nothing (TC-SAV-02), so the file is saved with one typed space.
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(400);
    check("a file with mixed line endings is saved with its edit and every line ending as it was", (await writes()).at(-1)?.key === "mixed" && (await writes()).at(-1)?.data === `${mixed} `, `last write of ${(await writes()).at(-1)?.key}: ${await label(page, "#xml-status")}`);

    // Open work without an encoding rule: counted, selected by F8, named in the menu, and Enter does nothing.
    const gaps = ALL_DOCS.find((d) => d.objectId === "o_szd.1267");
    await chooseDocument(page, gaps.objectId);
    await page.waitForFunction(() => document.getElementById("doc-meta").textContent.startsWith("o_szd.1267"), null, { timeout: 10000 });
    check("gaps count as open work", (await label(page, "#work-label")) === `${gaps.open} offene Stellen` && gaps.open > 0, await label(page, "#work-label"));
    check("the counter names the kinds of open work this document has", /Lücke \d+/.test(await page.getAttribute("#work-button", "data-tip")), await page.getAttribute("#work-button", "data-tip"));
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("F8");
    await page.waitForTimeout(300);
    const before = await editorText(page);
    check(
      "F8 selects a gap and the menu says its rule is open",
      (await label(page, "#actions-quote")).startsWith("„[...") &&
        (await page.isVisible("#actions-note")) &&
        (await label(page, "#actions-note")).startsWith("Lücke: Die Kodierungsregel ist noch offen") &&
        (await page.locator("#actions [data-suggested]").count()) === 0 &&
        (await page.evaluate(() => document.activeElement?.id === "actions")),
      await label(page, "#actions-note"),
    );
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    check("Enter on a kind without action changes nothing", (await editorText(page)) === before && !(await page.isVisible("#person-dialog")));
    await page.keyboard.press("Escape");
    check("no console errors (data safety run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});
