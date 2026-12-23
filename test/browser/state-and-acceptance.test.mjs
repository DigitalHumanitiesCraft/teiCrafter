// The document list, validation, acceptance and the edit after it, and an
// existing revisionDesc that gets its status set. Ported from runs of
// the single script that held the browser checks before; each check keeps its name from there.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { launch, openLetter, startServer, openFromDisk } from "./harness.mjs";
import { ALL_DOCS, INDEX, REICHNER, REICHNER_TEXT, chooseDocument, docStateText, editorText, label, lf, scenario, validate } from "./scenario.mjs";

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
test("the document list, the hanging indent, and the working state from validation through acceptance to an edit after it", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const { page, errors } = await open({ colorScheme: "dark" }, () => {
      delete window.showOpenFilePicker;
      delete window.showSaveFilePicker;
    });

    // At the narrow working width long lines wrap and the facsimile pane is about 26rem.
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(500);
    check("facsimile toolbar on one row at 900 px", (await page.locator(".pane-image .toolbar").first().boundingBox()).height < 50);
    const hang = await page.evaluate(() => {
      const range = document.createRange();
      for (const line of document.querySelectorAll(".cm-line")) {
        const chars = [];
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          for (let i = 0; i < n.data.length; i++) {
            if (!n.data[i].trim()) continue;
            range.setStart(n, i);
            range.setEnd(n, i + 1);
            const r = range.getClientRects()[0];
            if (r) chars.push(r);
          }
        }
        const start = chars[0];
        const continuation = start && chars.find((r) => r.top > start.top + start.height / 2);
        if (continuation) return { line: line.textContent.trim().slice(0, 30), content: Math.round(start.left), continuation: Math.round(continuation.left) };
      }
      return null;
    });
    check("a wrapped line continues right of its content start", !!hang && hang.continuation > hang.content, JSON.stringify(hang));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    await page.click("#docs-button");
    check("document list opens with every document", (await page.isVisible("#docs-dialog")) && (await label(page, "#docs-count")) === `${ALL_DOCS.length} Dokumente`, await label(page, "#docs-count"));
    check("the open document is marked in the list", (await page.locator(".doc-item[aria-current='true']", { hasText: "Anna Meingast" }).count()) === 1);
    await page.fill("#docs-query", "Reichner");
    check("search filters the list", (await page.locator(".doc-item").count()) === 1 && (await label(page, "#docs-count")) === `1 von ${ALL_DOCS.length} Dokumenten`, await label(page, "#docs-count"));
    await page.fill("#docs-query", "");
    await page.click("#docs-collections .chip >> text=Werke");
    const werke = INDEX.collections.find((c) => c.key === "werke").documents.length;
    const headings = await page.locator("#docs-list h3").allTextContents();
    check("a collection chip shows that collection only", (await page.locator(".doc-item").count()) === werke && headings.length === 1 && headings[0].startsWith("Werke"), headings.join(" | "));
    check("the pressed chip keeps the focus", await page.evaluate(() => document.activeElement?.textContent === "Werke"));
    await page.click("#docs-collections .chip >> text=Alle");
    await page.selectOption("#docs-state", "open");
    check("the state filter keeps documents with open spots", (await page.locator(".doc-item").count()) === ALL_DOCS.filter((d) => d.open > 0).length);
    await page.selectOption("#docs-state", "approved");
    check("the state filter for accepted documents", (await page.locator(".doc-item").count()) === ALL_DOCS.filter((d) => d.status === "approved").length);
    await page.selectOption("#docs-state", "");
    await page.click("#docs-close");

    // Unsaved work is not replaced without a question.
    await page.locator(".cm-content").click();
    await page.keyboard.type(" ");
    await chooseDocument(page, "o_szd.1750");
    await page.waitForTimeout(200);
    check("switching documents with unsaved work asks first", (await page.isVisible("#ask-dialog")) && (await label(page, "#ask-title")) === "Ungespeicherte Änderungen");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    check("cancelling keeps the open document and its edit", (await label(page, "#doc-title")).startsWith("Brief an Anna Meingast") && (await label(page, "#save-state")) === "Ungespeicherte Änderungen");

    const manifest = page.waitForRequest((r) => r.url().includes("o:szd.1750/sdef:IIIF/getManifest"), { timeout: 30000 }).catch(() => null);
    await chooseDocument(page, "o_szd.1750");
    await page.click("#ask-actions button[value='discard']");
    await page.waitForFunction(() => document.getElementById("doc-meta").textContent.startsWith("o_szd.1750"), null, { timeout: 30000 });
    // The facsimile loads after the text; its page label shows the new page count.
    await page
      .waitForFunction((pages) => document.querySelector("#page-label .page-long")?.textContent === `Seite 1 von ${pages}`, REICHNER.pages, { timeout: 30000 })
      .catch(() => {});
    check(
      "choosing an entry loads that document",
      (await label(page, "#doc-title")) === REICHNER.title.replace(/, SZ-\S+$/, "") && (await label(page, "#doc-meta")).startsWith("o_szd.1750.tei.xml") && (await label(page, "#save-state")) === "",
      await label(page, "#doc-title"),
    );
    check("the facsimile follows the chosen document", !!(await manifest) && (await label(page, "#page-label .page-long")) === `Seite 1 von ${REICHNER.pages}`, await label(page, "#page-label .page-long"));

    check("a document without open spots asks for validation", (await docStateText(page)) === "In Bearbeitung | noch nicht validiert", await docStateText(page));
    check("the chosen document is valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));
    check(
      "a valid document without open spots is ready for acceptance",
      (await docStateText(page)) === "Bereit zur Abnahme" && (await page.isVisible("#accept")) && (await label(page, "#accept")) === "Abnehmen",
      await docStateText(page),
    );

    // An edit inside the check's debounce interval must not be accepted on the
    // strength of the validation of the earlier text: here an element TEI does
    // not know, inserted and accepted at once.
    const validText = await editorText(page);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = EditorView.findFromDOM(document.querySelector(".cm-editor"));
      const at = view.state.doc.toString().indexOf("<p>") + 3;
      view.dispatch({ changes: { from: at, insert: "<unbekannt/>" } });
      document.getElementById("accept").click();
    });
    await page.waitForTimeout(400);
    check(
      "acceptance inside the debounce interval is refused",
      (await docStateText(page)) === "In Bearbeitung | noch nicht validiert" && !(await editorText(page)).includes('status="approved"') && (await label(page, "#xml-status")).startsWith("Nicht abgenommen"),
      `${await docStateText(page)}: ${await label(page, "#xml-status")}`,
    );
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check(
      "undoing back to the validated text restores its validation",
      (await editorText(page)) === validText && (await label(page, "#valid-label")) === "TEI-konform" && (await docStateText(page)) === "Bereit zur Abnahme",
      `${await label(page, "#valid-label")}, ${await docStateText(page)}`,
    );
    // Validating right after typing: the pending check must not discard the
    // result. A space after the root element keeps the document valid.
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.click("#check-button");
    await page.waitForFunction(() => document.getElementById("valid-label").textContent !== "Prüfe …", null, { timeout: 60000 });
    await page.waitForTimeout(1000);
    check("a validation right after typing stays shown", (await label(page, "#valid-label")) === "TEI-konform", await label(page, "#valid-label"));
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check("the restored text needs validating again", (await editorText(page)) === validText && (await validate(page)) === "TEI-konform" && (await docStateText(page)) === "Bereit zur Abnahme", await docStateText(page));

    await page.click("#accept");
    await page.waitForFunction(() => document.getElementById("valid-label").textContent === "TEI-konform", null, { timeout: 60000 }).catch(() => {});
    check("acceptance shows Abgenommen", (await docStateText(page)) === "Abgenommen" && (await page.isHidden("#accept")), await docStateText(page));
    check(
      "acceptance validates the accepted text again",
      (await label(page, "#valid-label")) === "TEI-konform" && (await label(page, "#xml-status")).startsWith("Abgenommen und gültig gegen TEI All"),
      `${await label(page, "#valid-label")}: ${await label(page, "#xml-status")}`,
    );
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#tei-save")]);
    const accepted = lf(readFileSync(await download.path(), "utf8"));
    const block = /[ \t]*<revisionDesc status="approved">\n[ \t]*<change when="\d{4}-\d{2}-\d{2}" status="approved">[^<]+<\/change>\n[ \t]*<\/revisionDesc>\n/;
    check(
      "acceptance adds one revisionDesc with an approving change and nothing else",
      accepted.match(/<revisionDesc\b/g)?.length === 1 && block.test(accepted) && accepted.replace(block, "") === REICHNER_TEXT,
    );
    check("the accepted document stays valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));
    check("validation keeps the accepted state", (await docStateText(page)) === "Abgenommen", await docStateText(page));
    await page.click("#docs-button");
    check("the list shows the accepted state", (await page.getAttribute(".doc-item[aria-current='true'] .doc-state-icon svg", "aria-label")) === "Abgenommen");
    await page.click("#docs-close");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.waitForTimeout(500);
    check("an edit after acceptance is named", (await docStateText(page)) === "Abgenommen | seither geändert", await docStateText(page));
    check("no console errors (document list run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("a document that already has a revisionDesc gets its status set and opens as accepted", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const fixture = REICHNER_TEXT.replace(/\n([ \t]*)<\/teiHeader>/, (_, indent) =>
      [
        "",
        `${indent}  <revisionDesc status="draft">`,
        `${indent}    <listChange>`,
        `${indent}      <change when="2026-10-01">Import aus szd-htr.</change>`,
        `${indent}    </listChange>`,
        `${indent}  </revisionDesc>`,
        `${indent}</teiHeader>`,
      ].join("\n"),
    );
    const { page, errors } = await open(
      { colorScheme: "light" },
      (text) => {
        window.__writes = [];
        const handle = {
          name: "revision.tei.xml",
          getFile: async () => new File([window.__writes.at(-1) ?? text], "revision.tei.xml", { lastModified: 1761800000000 + window.__writes.length }),
          createWritable: async () => ({ write: async (t) => window.__writes.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => {} }),
        };
        window.showOpenFilePicker = async () => [handle];
        window.showSaveFilePicker = async () => handle;
      },
      fixture,
    );
    await openFromDisk(page);
    await page.waitForTimeout(800);
    check("a draft revisionDesc is in progress", (await docStateText(page)).startsWith("In Bearbeitung"), await docStateText(page));
    check("the fixture with revisionDesc is valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));
    await page.click("#accept");
    await page.waitForTimeout(300);
    await page.click("#tei-save");
    await page.waitForTimeout(400);
    const written = lf((await page.evaluate(() => window.__writes))[0] ?? "");
    const desc = /<revisionDesc\b[^>]*>[\s\S]*?<\/revisionDesc>/.exec(written)?.[0] ?? "";
    const kept =
      written.match(/<revisionDesc\b/g)?.length === 1 &&
      desc.startsWith('<revisionDesc status="approved">') &&
      desc.match(/<change\b/g)?.length === 2 &&
      /<change when="\d{4}-\d{2}-\d{2}" status="approved">[^<]+<\/change>\n[ \t]*<\/listChange>/.test(desc);
    check("acceptance sets the status of the existing revisionDesc", kept, kept ? "" : JSON.stringify(desc));
    check("the accepted fixture stays valid against TEI All", (await validate(page)) === "TEI-konform", await label(page, "#xml-status"));
    await openFromDisk(page);
    await page.waitForTimeout(800);
    check("an accepted file opens as accepted", (await docStateText(page)) === "Abgenommen" && (await page.isHidden("#accept")), await docStateText(page));
    check("no console errors (revisionDesc run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("TC-NFR-05 checking and accepting by keyboard keep the focus: the check button has it while and after the check, and takes it from the button of the acceptance that goes away", { timeout: 90000 }, async () => {
  const clean = Buffer.from("<TEI xmlns=\"http://www.tei-c.org/ns/1.0\"><teiHeader><fileDesc><titleStmt><title>Probe</title></titleStmt><publicationStmt><p>Probe</p></publicationStmt><sourceDesc><p>Probe</p></sourceDesc></fileDesc></teiHeader><text><body><p>Ein Satz.</p></body></text></TEI>\n");
  const app = await openLetter(browser, server.origin, { bytes: clean, name: "probe.xml", expected: [] });
  const { page } = app;
  const focused = () => page.evaluate(() => document.activeElement?.id);
  try {
    await page.focus("#check-button");
    await page.keyboard.press("Enter");
    assert.equal(await page.getAttribute("#check-button", "aria-disabled"), "true", "a running check is told");
    assert.equal(await focused(), "check-button");
    await page.locator("#accept").waitFor({ state: "visible", timeout: 60000 });
    assert.equal(await focused(), "check-button");
    assert.equal(await page.getAttribute("#check-button", "aria-disabled"), null);
    await page.focus("#accept");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("doc-state")?.dataset.state === "approved", null, { timeout: 60000 });
    assert.equal(await focused(), "check-button");
  } finally {
    await app.close();
  }
});

test("TC-VAL-03 a finding of the validation leads to its place, and an edit afterwards says that the result no longer speaks of the text", { timeout: 90000 }, async () => {
  const faulty = "<TEI xmlns=\"http://www.tei-c.org/ns/1.0\"><teiHeader><fileDesc><titleStmt><title>Probe</title></titleStmt><publicationStmt><p>Probe</p></publicationStmt><sourceDesc><p>Probe</p></sourceDesc></fileDesc></teiHeader><text><body>\n<p>Ein Satz.</p>\n<p>Ein <unbekannt>Wort</unbekannt>.</p>\n<p>Ende.</p>\n</body></text></TEI>\n";
  const app = await openLetter(browser, server.origin, { bytes: Buffer.from(faulty), name: "probe.xml", expected: [] });
  const { page } = app;
  const checkLabel = (/** @type {RegExp} */ pattern) => page.waitForFunction((source) => new RegExp(source).test(document.getElementById("check-label")?.textContent ?? ""), pattern.source, { timeout: 60000 });
  try {
    await page.click("#check-button");
    await checkLabel(/fehler/);
    await page.locator("#xml-status button.link").first().click();
    assert.match((await page.locator("#editor .cm-activeLine").textContent()) ?? "", /unbekannt/);
    await page.keyboard.type("x");
    await checkLabel(/^(?!.*fehler).+/);
    assert.equal(await page.getAttribute("#check-button", "data-was-checked"), "", "the button says that an earlier result is out of date");
    assert.equal(await page.isHidden("#accept"), true);
  } finally {
    await app.close();
  }
});
