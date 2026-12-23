// Working through every HTR marker with F8 and Enter, and a file with Git
// conflict markers that is explained and resolved. Ported from runs of
// the single script that held the browser checks before; each check keeps its name from there.

import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { launch, openFromDisk, openLetter, press, startServer } from "./harness.mjs";
import { ACTIONS, ORIGINAL, label, scenario } from "./scenario.mjs";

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
// In the text view the delimiters of a deletion or insertion are hidden, and F8
// still selects the marker with them, which the action takes apart.
for (const view of ["xml", "text"]) {
  test(`every HTR marker is resolved with F8 and Enter${view === "text" ? " in the text view" : ""} and the saved file equals the rule-transformed original`, async (t) => {
    await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
      const { stripMarker, wrap } = await import("../../docs/core/js/actions.js");
      let expected = ORIGINAL;
      for (;;) {
        const spots = ACTIONS.filter((a) => a.resolves)
          .flatMap((a) => [...expected.matchAll(new RegExp(a.resolves.marker, "g"))].map((m) => ({ a, from: m.index, text: m[0] })))
          .sort((x, y) => x.from - y.from || y.text.length - x.text.length);
        if (!spots.length) break;
        const { a, from, text } = spots[0];
        expected = `${expected.slice(0, from)}${wrap(a, stripMarker(a, text))}${expected.slice(from + text.length)}`;
      }

      const { page, errors } = await open({}, () => {
        delete window.showOpenFilePicker;
        delete window.showSaveFilePicker;
      });
      const initial = await label(page, "#work-label");
      if (view === "text") {
        await page.click("#view-text");
        await page.waitForSelector(".cm-textview");
      }
      await page.locator(".cm-content").click();
      await page.keyboard.press("Control+Home");
      let steps = 0;
      /** The source each F8 selected, in order. @type {string[]} */
      const picked = [];
      while ((await label(page, "#work-label")) !== "Keine offenen Stellen" && steps < 20) {
        await page.keyboard.press("F8");
        await page.waitForTimeout(150);
        picked.push(
          await page.evaluate(async () => {
            const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
            const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
            const { from, to } = view.state.selection.main;
            return view.state.sliceDoc(from, to);
          }),
        );
        if (steps === 0) {
          const suggested = await page.evaluate(() => document.activeElement?.dataset.action);
          check("F8 selects a marker and focuses its suggested action", ["del", "unclear", "add"].includes(suggested), suggested);
          const quote = await label(page, "#actions-quote");
          // The XML view quotes the source, the text view what it draws, without marker characters.
          check("the menu quotes the selected text in full", quote.startsWith("„") && (view === "xml" ? quote.includes("[?]") : quote.length > 2 && !/~~|\[\?\]|[{}]/.test(quote)), quote);
          const visible = await page.evaluate(() => {
            const r = document.querySelector(".cm-selectionBackground")?.getBoundingClientRect();
            const s = document.querySelector(".cm-scroller").getBoundingClientRect();
            return !!r && r.left >= s.left && r.right <= s.right;
          });
          check("the selected marker is fully visible", visible);
        }
        await page.keyboard.press("Enter");
        await page.waitForTimeout(450);
        steps++;
      }
      check("all open spots resolved by F8 and Enter", (await label(page, "#work-label")) === "Keine offenen Stellen", `${initial}, ${steps} steps`);
      // The uncertain reading wraps the deletion marker in it, which the next F8 then resolves inside the new mark.
      const outer = picked.indexOf("H~~amb~~[?]");
      check("after resolving a marker F8 goes to the marker left inside it", outer >= 0 && picked[outer + 1] === "~~amb~~", picked.join(" | "));
      await page.keyboard.press("F8");
      await page.waitForTimeout(200);
      check("F8 without open spots says so", (await label(page, "#xml-status")) === "Keine offenen Stellen mehr.");
      check("still well-formed after marker edits", (await label(page, "#wf-label")) === "Wohlgeformt");
      await page.click("#check-button");
      await page.waitForFunction(() => document.getElementById("valid-label").textContent !== "Prüfe …", null, { timeout: 60000 });
      check("valid against TEI All after marker edits", (await label(page, "#valid-label")) === "TEI-konform", await label(page, "#xml-status"));
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#tei-save")]);
      const saved = readFileSync(await download.path(), "utf8");
      check("saved file equals the rule-transformed original", saved === expected, `${saved.length} vs ${expected.length}`);

      await press(page, "#img-in");
      await press(page, "#img-fit");
      check("no console errors (marker run)", errors.length === 0, errors.slice(0, 3).join(" | "));
    });
  });
}

test("a file with Git conflict markers is explained and can be resolved", async (t) => {
  await scenario(t, { browser, origin: server.origin }, async ({ check, open }) => {
    const lines = ORIGINAL.split("\n");
    const at = lines.findIndex((l) => l.includes("Herr Reichner"));
    const theirs = lines[at].replace("Herr Reichner", "Herrn Reichner");
    const conflicted = [...lines.slice(0, at), "<<<<<<< HEAD", lines[at], "=======", theirs, ">>>>>>> origin/main", ...lines.slice(at + 1)].join("\n");
    const resolved = [...lines.slice(0, at), theirs, ...lines.slice(at + 1)].join("\n");
    const { page, errors } = await open(
      { colorScheme: "dark" },
      (text) => {
        window.__writes = [];
        const handle = {
          name: "konflikt.tei.xml",
          getFile: async () => new File([window.__writes.at(-1) ?? text], "konflikt.tei.xml", { lastModified: 1761800000000 + window.__writes.length }),
          createWritable: async () => ({ write: async (t) => window.__writes.push(typeof t === "string" ? t : new TextDecoder("utf-8", { ignoreBOM: true }).decode(t)), close: async () => {} }),
        };
        window.showOpenFilePicker = async () => [handle];
        window.showSaveFilePicker = async () => handle;
      },
      conflicted,
    );
    await openFromDisk(page);
    await page.waitForTimeout(800);
    const first = at + 1;
    check("conflict named on the check button", (await label(page, "#wf-label")) === `Git-Konflikt Zeile ${first}`, await label(page, "#wf-label"));
    check("status explains the conflict from its first line", (await label(page, "#xml-status")).startsWith(`Git-Konflikt ab Zeile ${first}:`));
    check("each marker line is listed with a link", (await page.locator("#xml-status button.link").allTextContents()).join(",") === `Zeile ${first},Zeile ${first + 2},Zeile ${first + 4}`);
    await page.click("#xml-status button.link");
    await page.waitForTimeout(200);
    check("conflict markers underlined", (await page.locator(".cm-lintRange-error").count()) >= 1);
    await page.waitForTimeout(200);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(200);
    // Keep the other version: delete the start marker, the own version and the separator, then the end marker.
    for (let i = 0; i < 3; i++) await page.keyboard.press("Control+Shift+K");
    await page.waitForTimeout(500);
    check("the remaining marker is still listed", (await page.locator("#xml-status button.link").allTextContents()).join(",") === `Zeile ${first + 1}`);
    await page.click("#xml-status button.link");
    await page.keyboard.press("Control+Shift+K");
    await page.waitForTimeout(500);
    check("resolving the conflict makes the document well-formed", (await label(page, "#wf-label")) === "Wohlgeformt");
    await page.click("#tei-save");
    await page.waitForTimeout(400);
    const [written] = await page.evaluate(() => window.__writes);
    check("the resolved file keeps exactly the chosen version", written === resolved, `${written?.length} vs ${resolved.length}`);
    check("no console errors (conflict run)", errors.length === 0, errors.slice(0, 3).join(" | "));
  });
});

test("TC-VAL-01 a damaged file opens at the damaged line and the message names the file, whether a wrong end tag or a Git conflict damaged it, and an edit ends the note about the opening", { timeout: 60000 }, async () => {
  const lines = ORIGINAL.split("\n");
  const at = lines.findIndex((l) => l.includes("Herr Reichner"));
  const cases = [
    { name: "endtag.xml", text: ORIGINAL.replace("Herr Reichner", "Herr Reichner</hi>"), shows: "</hi>" },
    { name: "konflikt.xml", text: [...lines.slice(0, at), "<<<<<<< HEAD", lines[at], "=======", lines[at], ">>>>>>> origin/main", ...lines.slice(at + 1)].join("\n"), shows: "<<<<<<< HEAD" },
  ];
  for (const { name, text, shows } of cases) {
    assert.notEqual(text, ORIGINAL);
    const app = await openLetter(browser, server.origin, { bytes: Buffer.from(text), name, expected: [] });
    try {
      const { page } = app;
      const said = await page.locator("#xml-status").innerText();
      assert.ok(said.includes(name), said);
      assert.ok((await page.locator("#editor .cm-activeLine").textContent())?.includes(shows), String(await page.locator("#editor .cm-activeLine").textContent()));
      await page.keyboard.type("x");
      await page.waitForFunction((n) => !document.getElementById("xml-status")?.textContent?.includes(n), name, { timeout: 5000 });
    } finally {
      await app.close();
    }
  }
});
