// What a program that gives the folder (slot folder.open) needs so that a draft it keeps loses nothing: it is asked
// again where the person works on while a document opens, it gets the files as they were read, hears of a change of
// the register before the first write, and gets the notes that became comments. Beside it stand the ways on which an
// open note was written twice, and new files refused because the folder has handles of its own.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { folderPicker, launch, openEditor, save, startServer } from "./harness.mjs";

const COMMENTS = new URL("../editions/comments/", import.meta.url);
const DRAWINGS = new URL("../editions/drawings/", import.meta.url);
const REGISTER = new URL("../editions/register/", import.meta.url);

/** @type {import("playwright").Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/** Opens an edition whose folder a program gives, which leaves what it is given in `__work`. @param {URL} edition @param {(page: import("playwright").Page, errors: string[]) => Promise<void>} body */
async function scene(edition, body) {
  const server = await startServer(fileURLToPath(edition));
  const data = new URL("data/", edition);
  /** @type {Record<string, string>} */
  const files = {};
  for (const name of await readdir(data)) if (/\.(xml|json)$/.test(name)) files[name] = Buffer.from((await readFile(new URL(name, data), "utf8")).replace(/\r\n/g, "\n")).toString("base64");
  const source = await readFile(new URL("edition/edition.js", edition), "utf8");
  const slot = /folder: \{(.*?)\},/;
  assert.match(source, slot);
  const app = await openEditor(browser, server.origin, {
    expected: [],
    async prepare(context) {
      await context.route("**/edition/edition.js", (route) => route.fulfill({ contentType: "text/javascript", body: source.replace(slot, "folder: {$1, open: async (work) => { globalThis.__work = work; return showDirectoryPicker(); } },").replace("{,", "{") }));
      await folderPicker(context, files);
      await context.addInitScript(() => sessionStorage.setItem("teicrafter-comments:pseudonym-declined", "1"));
    },
  });
  try {
    app.page.on("dialog", (d) => void d.accept());
    await body(app.page, app.errors);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
    await server.close();
  }
}
/** @param {import("playwright").Page} page @param {string} path */
async function open(page, path) {
  await page.waitForFunction(() => "__work" in window);
  assert.equal(await page.evaluate((p) => /** @type {any} */ (window).__work.open(p), path), true);
}
/** @param {import("playwright").Page} page @param {string} path */
const disk = (page, path) => page.evaluate((p) => /** @type {any} */ (window).__folderRead(p), path);
/** @param {import("playwright").Page} page */
const notes = async (page) => JSON.parse(await disk(page, "garten.work.json")).notes;
/** Begins a comment on two words of the first leaf. @param {import("playwright").Page} page */
async function comment(page) {
  await page.evaluate(async () => {
    const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
    const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
    const doc = view.state.doc.toString();
    view.dispatch({ selection: { anchor: doc.indexOf(">", doc.indexOf('xml:id="g16"')) + 1, head: doc.indexOf("</w>", doc.indexOf('xml:id="g17"')) }, userEvent: "select" });
    view.focus();
  });
  await page.click("#apparatus-button");
  await page.fill("#comment-text-0", "Halber Satz");
  await page.fill("#comment-writer", "EF");
}
const closed = (/** @type {import("playwright").Page} */ page) => page.waitForFunction(() => /** @type {HTMLElement | null} */ (document.querySelector(".comment-form"))?.hidden);

test("TC-EDT-17 the program is asked again where the person works on while a document opens, and gets the files as they were read", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    const seen = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const text = () => /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      const work = /** @type {any} */ (window).__work;
      /** The text each time the program was asked to keep it, the answers, and the files. @type {any} */
      const told = { kept: [], opened: [], files: [] };
      work.kept = async () => (told.kept.push(text().state.doc.toString().includes("SPÄT")), true);
      let first = true;
      work.onOpen = async () => {
        await new Promise((ok) => setTimeout(ok, 20));
        if (first) text().dispatch({ changes: { from: text().state.doc.toString().indexOf("</body>"), insert: "<!--SPÄT-->" }, userEvent: "input.type" });
        first = false;
        return (/** @type {boolean} */ open, /** @type {File[]} */ files) => {
          told.opened.push(open);
          if (open) told.files = files?.map((f) => f.name) ?? [];
        };
      };
      await work.open("wetter.xml");
      return told;
    });
    assert.equal(seen.kept.at(-1), true, "the letter typed meanwhile is asked about");
    assert.deepEqual(seen.opened, [false, true]);
    assert.deepEqual(seen.files.sort(), ["wetter.app.xml", "wetter.xml"]);
  }));

test("TC-EDT-17 a change of a register entry is told to the program with its files before the first write, and a refusal leaves all as it was", { timeout: 60000 }, () =>
  scene(REGISTER, async (page) => {
    const names = ["brief.xml", "register.json"];
    await page.waitForFunction(() => "__work" in window);
    await page.evaluate(() => void (/** @type {any} */ (window).__work.onData = (/** @type {string} */ name, /** @type {string} */ text, /** @type {File} */ file) => (/** @type {any} */ (window).__data = [name, file?.name, file?.size === new TextEncoder().encode(text).length])));
    await open(page, "brief.xml");
    const was = await Promise.all(names.map((n) => disk(page, n)));
    await page.click("#column-register");
    await page.click('#register-list > li:has-text("Anna Muster") .register-places-button');
    await page.waitForFunction(() => /^\d+ Stellen? in/.test(document.getElementById("places-status")?.textContent ?? ""));
    await page.evaluate(() => void (/** @type {any} */ (window).__work.onTogether = async (/** @type {any[]} */ handles) => {
      /** @type {any} */ (window).__told = handles.map((h) => h.path);
      throw new Error("Es gibt einen Entwurf.");
    }));
    const change = async () => {
      await page.click("#places-change");
      await page.fill("#places-id", "Anna_Neu");
      await page.keyboard.press("Enter");
      await page.click('#ask-dialog button:text-is("Ändern")');
    };
    await change();
    await page.waitForFunction(() => document.getElementById("places-message")?.textContent || document.getElementById("places-form")?.hidden);
    assert.deepEqual(await Promise.all(names.map((n) => disk(page, n))), was);
    assert.match((await page.locator("#places-message").textContent()) ?? "", /Es gibt einen Entwurf/);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__told), names);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__data ?? null), ["register.json", "register.json", true]);
  }));

test("TC-EDT-25 a comment given back to its form counts as unfinished also where it equals the note it was begun from", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    await comment(page);
    const pending = () => page.evaluate(() => /** @type {any} */ (window).__work.comment());
    const held = await pending();
    // As after a write of the notes that failed: the form has the note, and no file holds it.
    held.note = { id: "n_1", from: "g16", to: "g17", text: "Halber Satz", words: held.words, by: "EF", at: new Date().toISOString(), state: "open" };
    await page.reload();
    await open(page, "garten.xml");
    assert.equal(await page.evaluate((h) => /** @type {any} */ (window).__work.resumeComment(h), held), true);
    assert.deepEqual((await pending())?.texts, held.texts);
    await page.click("#comment-keep");
    await closed(page);
    assert.deepEqual((await notes(page)).map((/** @type {any} */ n) => n.text), ["Halber Satz"]);
  }));

test("TC-EDT-25 a second click on leaving a comment open writes no second note", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    await comment(page);
    await page.evaluate(() => {
      const keep = /** @type {HTMLElement} */ (document.getElementById("comment-keep"));
      keep.click();
      keep.click();
    });
    await closed(page);
    await page.waitForTimeout(300);
    assert.deepEqual((await notes(page)).map((/** @type {any} */ n) => n.text), ["Halber Satz"]);
  }));

test("TC-EDT-25 a note that became a comment in a draft is settled by the save after the draft was set in", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    await comment(page);
    await page.click("#comment-keep");
    await closed(page);
    await page.click("#column-comments");
    await page.locator('[data-shows="notes"]').click();
    await page.locator(".comment-row button").first().click();
    await page.locator(".comment-here [data-note] button", { hasText: "Weiterschreiben" }).click();
    await page.selectOption("#comment-form-type", "sache");
    await page.click("#comment-enter");
    await closed(page);
    /** The draft as a program would keep it, and as it would set it in while the document opens. */
    const draft = await page.evaluate(async () => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const { companionsOf, companionText } = await import("./core/js/companions.js");
      const { finishedOf } = await import("./core/js/commentfield.js");
      const { state } = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      /** @type {any} */ (window).__folderKeep();
      return { text: state.doc.toString(), companion: companionText(companionsOf(state)[0]), notes: JSON.parse(JSON.stringify(finishedOf(state))) };
    });
    assert.equal(draft.notes.length, 1);
    await page.reload();
    await page.waitForFunction(() => "__work" in window);
    await page.evaluate(async (draft) => {
      const { EditorView, Transaction } = await import("./core/vendor/codemirror/codemirror.js");
      const { companionsOf, companionEdit } = await import("./core/js/companions.js");
      const { finishedAgain } = await import("./core/js/commentfield.js");
      const { APP_EDIT } = await import("./core/js/editor.js");
      /** @type {any} */ (window).__work.onOpen = async () => () => {
        const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
        const [c] = companionsOf(view.state);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: draft.text },
          effects: [companionEdit(c, [{ from: 0, to: c.doc.length, insert: draft.companion }]), ...finishedAgain(draft.notes)],
          annotations: Transaction.addToHistory.of(false),
          userEvent: APP_EDIT,
        });
      };
    }, draft);
    await open(page, "garten.xml");
    await save(page, /Gespeichert/, { state: false });
    await page.waitForTimeout(500);
    assert.match(await disk(page, "garten.app.xml"), /Halber Satz/);
    assert.deepEqual((await notes(page)).map((/** @type {any} */ n) => n.state), ["settled"]);
  }));

test("TC-EDT-25 a note changed elsewhere is kept beside the own version once, also after a second click", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    await comment(page);
    await page.click("#comment-keep");
    await closed(page);
    // A second note, whose words are gone, is settled from the list while the first one stands in the form.
    const file = JSON.parse(await disk(page, "garten.work.json"));
    file.notes.push({ ...file.notes[0], id: "n_other", from: "gone", to: "gone", text: "Zweite Notiz" });
    await page.evaluate((text) => (/** @type {any} */ (window).__folderEdit("garten.work.json", text), /** @type {any} */ (window).__folderKeep()), JSON.stringify(file));
    await page.reload();
    await open(page, "garten.xml");
    await page.click("#column-comments");
    await page.locator('[data-shows="notes"]').click();
    await page.locator(".comment-row", { hasText: "Halber Satz" }).locator("button").first().click();
    await page.locator(".comment-here [data-note] button", { hasText: "Weiterschreiben" }).click();
    await page.fill("#comment-text-0", "Eigener Text");
    // Another window changes the first note, and settling the second reads it.
    file.notes[0].text = "Von anderswo";
    await page.evaluate((text) => /** @type {any} */ (window).__folderEdit("garten.work.json", text), JSON.stringify(file));
    await page.locator(".comment-row", { hasText: "Zweite Notiz" }).locator("button", { hasText: "Erledigt" }).evaluate((b) => /** @type {HTMLElement} */ (b).click());
    for (let n = 0; n < 50 && (await notes(page)).every((/** @type {any} */ x) => x.state === "open"); n++) await page.waitForTimeout(50);
    await page.evaluate(() => {
      const keep = /** @type {HTMLElement} */ (document.getElementById("comment-keep"));
      keep.click();
      keep.click();
    });
    await closed(page);
    await page.waitForTimeout(300);
    assert.deepEqual((await notes(page)).map((/** @type {any} */ n) => n.text).sort(), ["Eigener Text", "Von anderswo", "Zweite Notiz"]);
  }));

test("TC-EDT-25 the program gets a description of an image as it is being typed", { timeout: 60000 }, () =>
  scene(DRAWINGS, async (page) => {
    await open(page, "garden-1.xml");
    await page.evaluate(() => /** @type {any} */ (window).__work.readAttached());
    await page.click("#view-text");
    if (await page.isHidden("#image-sheet")) await page.click("#image-sheet-button");
    await page.click('#image-sheet [data-focus="z_rose"]');
    await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      w.__changes = 0;
      w.__work.onChange = () => w.__changes++;
    });
    const data = () => page.evaluate(() => /** @type {any} */ (window).__work.data());
    assert.deepEqual(await data(), {});
    const title = page.locator("#image-sheet").getByLabel("Title", { exact: true });
    await title.fill("Halbe Rose");
    assert.match((await data())["drawings.xml"] ?? "", /Halbe Rose/);
    assert.ok((await page.evaluate(() => /** @type {any} */ (window).__changes)) > 0, "the program hears of it");
    assert.equal(await title.inputValue(), "Halbe Rose");
    assert.equal(await title.evaluate((el) => el === document.activeElement), true, "the field is not left for it");
  }));

test("TC-SAV-08 a document of a folder a program gives is saved as new files into a folder of the browser", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    const was = await disk(page, "garten.xml");
    await page.evaluate(async (was) => {
      const { EditorView } = await import("./core/vendor/codemirror/codemirror.js");
      const view = /** @type {any} */ (EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector("#editor .cm-editor"))));
      view.dispatch({ changes: { from: view.state.doc.toString().indexOf("</body>"), insert: "<!--NEU-->" }, userEvent: "input.type" });
      /** @type {any} */ (window).__folderEdit("garten.xml", `${was}\n`);
      // The private file system of the browser gives real handles, and the dialog checks its options as the real one does.
      const dir = await navigator.storage.getDirectory();
      // The folder holds an older file of the name, which is compared with the opened ones and asked about.
      await dir.getFileHandle("neu.xml", { create: true });
      /** @type {any} */ (window).showDirectoryPicker = async (/** @type {any} */ { startIn } = {}) => {
        if (startIn !== undefined && typeof startIn !== "string" && !(startIn instanceof FileSystemHandle)) throw new TypeError("not of type 'FileSystemHandle'");
        return dir;
      };
      /** @type {any} */ (window).__new = async () => {
        /** @type {Record<string, string>} */
        const all = {};
        for await (const h of /** @type {any} */ (dir).values()) all[h.name] = await (await h.getFile()).text();
        return all;
      };
    }, was);
    const ofFolder = () => page.evaluate(() => /** @type {any} */ (window).__work.ofFolder());
    assert.equal(await ofFolder(), true);
    await page.click("#tei-save");
    await page.click('#ask-dialog button:text-is("Als neue Datei speichern")');
    await page.fill("#asnew-name", "neu.xml");
    await page.click("#asnew-choose");
    await page.waitForFunction(() => /neu\.xml/.test(document.getElementById("ask-dialog")?.innerText ?? "") || /^Nicht gespeichert/.test(document.getElementById("xml-status")?.textContent ?? ""));
    if (await page.isVisible("#ask-dialog")) await page.click("#ask-actions button[value='overwrite']");
    await page.waitForFunction(() => /^(Gespeichert|Nicht gespeichert)/.test(document.getElementById("xml-status")?.textContent ?? ""));
    const made = await page.evaluate(() => /** @type {any} */ (window).__new());
    assert.deepEqual(Object.keys(made).sort(), ["neu.app.xml", "neu.xml"], await page.locator("#xml-status").innerText());
    assert.match(made["neu.xml"], /<!--NEU-->/);
    assert.equal(await disk(page, "garten.xml"), `${was}\n`);
   assert.equal(await ofFolder(), false, "the program hears that the document is no longer the one of its folder");
  }));

test("TC-EDT-17 what is typed into a comment while a dropped file is still being read is asked about", { timeout: 60000 }, () =>
  scene(COMMENTS, async (page) => {
    await open(page, "garten.xml");
    await comment(page);
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name === "other.xml") {
          const field = /** @type {HTMLTextAreaElement} */ (document.getElementById("comment-text-0"));
          field.value += " SPÄT";
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return read.call(this);
      };
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["<TEI xmlns='http://www.tei-c.org/ns/1.0'/>"], "other.xml"));
      document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    });
    await page.click("#ask-actions button[value='discard']");
    await page.waitForFunction(() => /** @type {any} */ (document.getElementById("comment-text-0"))?.value.endsWith("SPÄT") || document.getElementById("doc-meta")?.textContent?.startsWith("other.xml"));
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible("#ask-dialog"), true, "the letters typed meanwhile went without a question");
  }));
