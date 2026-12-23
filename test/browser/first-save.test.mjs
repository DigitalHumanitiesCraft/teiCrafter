// The first save of a document that has no file of its own yet (TC-SAV-06): one of the site or a given one goes into
// the file the save dialog returns. The browser empties that file before the editor gets it, so a state that is newer
// than the text opened, as after a pull, has to be noticed before the dialog, at the source of the text.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { caretAfter, LETTER, launch, openEditor, sameWrites, save, saveState, startServer, status } from "./harness.mjs";

const NAME = "o_szd.1222.tei.xml";
const TEXT = LETTER.toString("utf8");
/** What another person wrote into the file meanwhile. */
const NEWER = Buffer.from(TEXT.replace("Liebe Frau Meingast!", "Liebe Frau Meingast,"), "utf8");
const EDITED = Buffer.from(TEXT.replace("Liebe Frau Meingast!", "Liebe Frau Meingast! X"), "utf8");
assert.ok(!NEWER.equals(LETTER) && !EDITED.equals(LETTER));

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

/** @param {import("playwright").Page} page @param {string} [as] */
const opened = async (page, as = NAME) => {
  await page.waitForFunction((n) => document.getElementById("doc-meta")?.textContent?.startsWith(n), as);
  await page.waitForFunction(() => document.getElementById("wf-label")?.textContent !== "Prüfe …");
};
/** Drops the letter as a file. @param {import("playwright").Page} page @param {string} [as] its name */
const dropLetter = async (page, as = NAME) => {
  // The start page shows once the editor has set up its file handling, which a drop needs.
  await page.waitForSelector("#start", { state: "visible" });
  await page.evaluate(
    ({ name, text }) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([text], name));
      document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    },
    { name: as, text: TEXT },
  );
  await opened(page, as);
};

/**
 * The two ways to a document without a file, each with the change another program makes to its source afterwards.
 * @type {Record<string, (page: import("playwright").Page, t: import("node:test").TestContext) => Promise<() => Promise<unknown>>>}
 */
const WAYS = {
  "a document of the site": async (page) => {
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
    return () => page.route(`**/data/${NAME}`, (route) => route.fulfill({ body: NEWER }));
  },
  // A real file on the disk: what the browser says of one that changed is what the question rests on.
  "a file given without a handle": async (page, t) => {
    const folder = await mkdtemp(join(tmpdir(), "first-save-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const path = join(folder, NAME);
    await writeFile(path, LETTER);
    await page.waitForSelector("#start", { state: "visible" });
    await page.setInputFiles("#tei-file", path);
    await opened(page);
    return () => writeFile(path, NEWER);
  },
};
const said = (/** @type {import("playwright").Page} */ page) =>
  page.waitForFunction(() => /** @type {any} */ (document.getElementById("ask-dialog")).open || /^Gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""));

for (const [way, open] of Object.entries(WAYS)) {
  test(`TC-SAV-06 the first save of ${way} says before the dialog that its source has changed`, async (t) => {
    const app = await openEditor(browser, server.origin, { bytes: NEWER });
    try {
      const { page } = app;
      const change = await open(page, t);
      await caretAfter(page, "Liebe Frau Meingast!");
      await page.keyboard.type(" X");
      await change();
      await page.click("#tei-save");
      await said(page);
      const held = () => page.evaluate(() => /** @type {any} */ (window).__disk.bytes.length);
      assert.equal(await held(), NEWER.length, "the dialog emptied the newer file without a question");
      assert.match(await page.innerText("#ask-dialog"), /hat sich geändert, seit der Editor die Datei geöffnet hat/);
      await page.click("#ask-actions button[value='']");
      await page.waitForFunction(() => /^Nicht gespeichert/.test(document.getElementById("xml-status")?.innerText ?? ""));
      assert.equal(await held(), NEWER.length);
      assert.notEqual(await saveState(page), "");
      await page.click("#tei-save");
      await page.click("#ask-actions button[value='choose']");
      await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
      sameWrites(await app.writes(), [EDITED]);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });

  test(`TC-SAV-06 the first save of ${way} asks nothing where its source is unchanged`, async (t) => {
    const app = await openEditor(browser, server.origin, { bytes: LETTER });
    try {
      await open(app.page, t);
      await caretAfter(app.page, "Liebe Frau Meingast!");
      await app.page.keyboard.type(" X");
      await save(app.page, /^Gespeichert in/);
      assert.match(await status(app.page), /^Gespeichert in/);
      sameWrites(await app.writes(), [EDITED]);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

test("TC-SAV-06 the first save says so where the site answers too late for a comparison", async () => {
  const app = await openEditor(browser, server.origin, { bytes: NEWER });
  try {
    const { page } = app;
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await page.route(`**/data/${NAME}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      await route.fulfill({ body: NEWER }).catch(() => {});
    });
    await page.click("#tei-save");
    await said(page);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__disk.bytes.length), NEWER.length, "the dialog emptied the newer file without a question");
    assert.match(await page.innerText("#ask-dialog"), /ließ sich nicht rechtzeitig mit der Quelle vergleichen/);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a document of the site opened again after it was saved is said to be older, and its first save asks", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /^Gespeichert in/);
    await page.reload();
    await opened(page);
    assert.match(await page.innerText("#xml-status"), new RegExp(`schon einmal in ${NAME.replaceAll(".", "\\.")} gespeichert`));
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" Y");
    // The disk of the test starts anew with the page. It holds what was saved.
    await page.evaluate((text) => { /** @type {any} */ (window).__disk.bytes = new TextEncoder().encode(text); }, EDITED.toString("utf8"));
    await page.click("#tei-save");
    await said(page);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__disk.bytes.length), EDITED.length, "the dialog emptied the saved file without a question");
    assert.match(await page.innerText("#ask-dialog"), /fehlen diese Änderungen/);
    await page.click("#ask-actions button[value='']");
    // Once the site has what was saved, nothing is said any more.
    await page.route(`**/data/${NAME}`, (route) => route.fulfill({ body: EDITED }));
    page.once("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await opened(page);
    assert.doesNotMatch(await page.innerText("#xml-status"), /schon einmal/);
  } finally {
    await app.close();
  }
});

/** Lets the disk of a page hold what another window or program wrote. @param {import("playwright").Page} page @param {Buffer} bytes */
const holds = (page, bytes) =>
  page.evaluate((text) => {
    const disk = /** @type {any} */ (window).__disk;
    disk.bytes = new TextEncoder().encode(text);
    disk.mtime += 5000;
  }, bytes.toString("utf8"));
const size = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => /** @type {any} */ (window).__disk.bytes.length);
/** Notes the names the save dialog is opened with. @param {import("playwright").Page} page */
const noteNames = (page) =>
  page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const pick = w.showSaveFilePicker;
    w.__proposed = [];
    w.showSaveFilePicker = (/** @type {any} */ options) => (w.__proposed.push(options.suggestedName), pick(options));
  });
const proposed = (/** @type {import("playwright").Page} */ page) => page.evaluate(() => /** @type {any} */ (window).__proposed);
const OTHER = NAME.replace(".tei.xml", "-neu.tei.xml");

/** Lets the save dialog return a file of the proposed name, or of `as`, and notes what was proposed. @param {import("playwright").Page} page @param {string} [as] */
const takesName = (page, as = "") =>
  page.evaluate((as) => {
    const w = /** @type {any} */ (window);
    const pick = w.showSaveFilePicker;
    w.__proposed = [];
    w.showSaveFilePicker = async (/** @type {any} */ options) => (w.__proposed.push(options.suggestedName), { ...(await pick()), name: as || options.suggestedName });
  }, as);
/** Types into the opened letter and saves it, choosing a place where it asks. Resolves to whether it asked. @param {import("playwright").Page} page @param {string} typed */
const typeAndSave = async (page, typed) => {
  await caretAfter(page, "Liebe Frau Meingast!");
  await page.keyboard.type(typed);
  await page.click("#tei-save");
  await said(page);
  const asked = await page.evaluate(() => /** @type {any} */ (document.getElementById("ask-dialog")).open);
  if (asked) await page.click("#ask-actions button[value='choose']");
  await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
  return asked;
};

for (const [way, again] of Object.entries({
  "a document of the site": async (/** @type {import("playwright").Page} */ page) => {
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
  },
  "an old copy given again": async (/** @type {import("playwright").Page} */ page) => {
    await page.goto(`${server.origin}/`);
    await dropLetter(page);
  },
}))
  test(`TC-SAV-06 the dialog never proposes a file this browser saved ${way} in before`, async () => {
    const app = await openEditor(browser, server.origin, { bytes: LETTER });
    try {
      const { page } = app;
      const names = [];
      for (const typed of [" X", " Y", " Z", " W"]) {
        await again(page);
        await takesName(page);
        assert.equal(await typeAndSave(page, typed), names.length > 0, typed);
        names.push(...(await proposed(page)));
      }
      assert.deepEqual(names, [NAME, OTHER, NAME.replace(".tei.xml", "-neu-2.tei.xml"), NAME.replace(".tei.xml", "-neu-3.tei.xml")]);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });

test("TC-SAV-06 once the site has shown what was saved, a newer version of the site is not said to be older", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
    assert.equal(await typeAndSave(page, " X"), false);
    let site = EDITED;
    await page.route(`**/data/${NAME}`, (route) => route.fulfill({ body: site }));
    for (const next of [EDITED, Buffer.from(EDITED.toString("utf8").replace("</TEI>", "<!--später--></TEI>"), "utf8")]) {
      site = next;
      await page.reload();
      await opened(page);
      assert.doesNotMatch(await page.innerText("#xml-status"), /schon einmal/);
    }
    assert.equal(await typeAndSave(page, " Y"), false, "the newer version of the site asks as if it were older");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a template given again after other files were made from it asks nothing", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    // The second name holds the same bytes, so only the name tells it from the file that was saved.
    for (const [as, into] of [["vorlage.xml", "brief-1.xml"], ["vorlage.xml", "brief-2.xml"], ["brief-3.xml", "brief-3.xml"], ["vorlage.xml", "brief-4.xml"], ["other.xml", "brief-5.xml"]]) {
      await page.goto(`${server.origin}/`);
      await dropLetter(page, as);
      assert.doesNotMatch(await page.innerText("#xml-status"), /schon einmal/, as);
      await takesName(page, into);
      assert.equal(await typeAndSave(page, " X"), false, `${as} into ${into}`);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a window opened before another one saved the same document asks at its first save", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    const second = await page.context().newPage();
    for (const window of [page, second]) {
      await window.goto(`${server.origin}/?doc=data/${NAME}`);
      await opened(window);
    }
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /^Gespeichert in/);
    await holds(second, EDITED);
    await noteNames(second);
    await caretAfter(second, "Liebe Frau Meingast!");
    await second.keyboard.type(" Y");
    await second.click("#tei-save");
    await said(second);
    assert.equal(await size(second), EDITED.length, "the dialog emptied the file of the other window without a question");
    assert.match(await second.innerText("#ask-dialog"), /fehlen diese Änderungen/);
    await second.click("#ask-actions button[value='choose']");
    await second.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.deepEqual(await proposed(second), [OTHER], "the dialog proposes the file whose text would be lost");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 an old copy given again after it was saved is said to be older, and its first save asks", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    await dropLetter(page);
    assert.doesNotMatch(await page.innerText("#xml-status"), /schon einmal/);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /^Gespeichert in/);
    await page.reload();
    await dropLetter(page);
    assert.match(await page.innerText("#xml-status"), /schon einmal in .* gespeichert/);
    await holds(page, EDITED);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" Y");
    await page.click("#tei-save");
    await said(page);
    assert.equal(await size(page), EDITED.length, "the dialog emptied the saved file without a question");
    assert.match(await page.innerText("#ask-dialog"), /fehlen diese Änderungen/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a file changed on the disk is not the name proposed for a save as new file", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    await page.click("#start-open");
    await opened(page);
    // The dialog of a browser returns a handle of its own, never the one of the opened file.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      const pick = w.showSaveFilePicker;
      w.showSaveFilePicker = async () => ({ ...(await pick()) });
    });
    await noteNames(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await holds(page, NEWER);
    await page.click("#tei-save");
    await said(page);
    await page.click("#ask-actions button[value='copy']");
    await page.waitForFunction(() => /^Gespeichert in/.test(document.getElementById("xml-status")?.innerText ?? ""));
    assert.deepEqual(await proposed(page), [OTHER]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

/** @type {Record<string, (page: import("playwright").Page) => Promise<unknown>>} */
const REFUSALS = {
  "the permission": (page) =>
    page.evaluate(() => {
      const w = /** @type {any} */ (window);
      const pick = w.showSaveFilePicker;
      w.showSaveFilePicker = async () => Object.assign(await pick(), { queryPermission: async () => "prompt", requestPermission: async () => "denied" });
    }),
  "the write": (page) => page.evaluate(() => void (/** @type {any} */ (window).__disk.fail = true)),
};
for (const [what, refuse] of Object.entries(REFUSALS)) {
  test(`TC-SAV-06 a first save refused at ${what} says that a file chosen there may be empty now`, async () => {
    const app = await openEditor(browser, server.origin, { bytes: NEWER });
    try {
      const { page } = app;
      await page.goto(`${server.origin}/?doc=data/${NAME}`);
      await opened(page);
      await refuse(page);
      await caretAfter(page, "Liebe Frau Meingast!");
      await page.keyboard.type(" X");
      await save(page, /^Nicht gespeichert/);
      assert.equal(await size(page), 0);
      assert.match(await status(page), /^Nicht gespeichert.* Falls es .+ schon vorher gab, hat der Browser die Datei beim Auswählen geleert/s);
      assert.notEqual(await saveState(page), "");
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

/** @param {import("playwright").BrowserContext} context */
const keepsNothing = (context) => context.addInitScript(() => void (Storage.prototype.setItem = () => { throw new DOMException("refused", "QuotaExceededError"); }));

test("TC-SAV-06 a browser that keeps nothing says of a given file what holds for it, since a reload shows the start page", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER, prepare: keepsNothing });
  try {
    const { page } = app;
    await dropLetter(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /^Gespeichert in/);
    assert.match(await status(page), /kann sich nicht merken/);
    assert.match(await status(page), /Öffne beim nächsten Mal die gespeicherte Datei/);
    assert.doesNotMatch(await status(page), /Neuladen/);
    await page.reload();
    await page.waitForSelector("#start", { state: "visible" });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-SAV-06 a browser that keeps nothing says at the first save that a reload brings the older text back", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER, prepare: keepsNothing });
  try {
    const { page } = app;
    await page.goto(`${server.origin}/?doc=data/${NAME}`);
    await opened(page);
    await caretAfter(page, "Liebe Frau Meingast!");
    await page.keyboard.type(" X");
    await save(page, /^Gespeichert in/);
    assert.match(await status(page), /kann sich nicht merken/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("TC-EDT-17 what is typed while a chosen file is still being read is asked about", async () => {
  const app = await openEditor(browser, server.origin, { bytes: LETTER });
  try {
    const { page } = app;
    await dropLetter(page);
    await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector(".cm-editor"))));
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name === "other.xml") view.dispatch({ changes: { from: view.state.doc.toString().indexOf("Liebe Frau"), insert: "SPÄT " }, userEvent: "input.type" });
        return read.call(this);
      };
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([view.state.doc.toString()], "other.xml"));
      document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    });
    await page.waitForFunction(() => /** @type {any} */ (document.getElementById("ask-dialog")).open || document.getElementById("doc-meta")?.textContent?.startsWith("other.xml"));
    assert.equal(await page.evaluate(() => /** @type {any} */ (document.getElementById("ask-dialog")).open), true);
    await page.click("#ask-actions button[value='']");
    assert.match((await app.text()) ?? "", /SPÄT/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
