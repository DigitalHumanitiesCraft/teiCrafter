// TC-EDT-25 what the comment field reads and keeps, without a browser: the
// list of comments and open notes in the order of the text, their words and
// places, the search, the anchor of a note, and the work file beside the
// document, whose notes no write of somebody else may cost.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import edition from "../editions/comments/edition/edition.js";
import { createApparatusFiles } from "../../docs/core/js/apparatusfiles.js";
import { companionOf, companionsExtension, companionsOf, loadCompanions } from "../../docs/core/js/companions.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";
import { addedText, changedType, differ, matching, noteAnchor, readComments, signed, wordRange } from "../../docs/core/js/comments.js";
import { scan } from "../../docs/core/js/lib/xmlscan.js";
import { readWork } from "../../docs/core/js/workfile.js";
import { content, createWorkNotes, together, workPath } from "../../docs/core/js/worknotes.js";

const data = (/** @type {string} */ name) => readFileSync(new URL(`../editions/comments/data/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TEXT = data("garten.xml");
const APP = data("garten.app.xml");
const slot = /** @type {any} */ (edition.apparatus);
const words = { element: "w", firstChild: ["choice"] };
const view = /** @type {any} */ ({ root: "body", lineBreak: "lb", pageBreak: "pb", lineNumbers: { restartAt: ["page"] }, placeLabels: { page: "Seite {n}" } });
/** @param {string} id @param {Record<string, any>} [more] */
const note = (id, more = {}) => /** @type {any} */ ({ id, from: "g4", to: "g4", text: "", by: "EF", at: "2026-01-02T10:00:00.000Z", state: "open", ...more });
const read = (/** @type {any} */ more = {}) => readComments({ slot, text: TEXT, entries: APP, words, view, ...more });

test("TC-EDT-25 comments and notes stand in the order of the text, each with its words, kind, person and place, and a note whose words are gone stays at the end", () => {
  const { items, problem } = read({ notes: [note("n_gone", { from: "g900", to: "g900", words: "weg" }), note("n_1")] });
  assert.equal(problem, "");
  assert.deepEqual(items.map((x) => [x.kind, x.words, x.person, x.from >= 0]), [
    ["note", "wir", "EF", true],
    ["entry", "Pastinaken", "AB", true],
    ["entry", "noch klamm", "CD", true],
    ["entry", "Miete", "AB", true],
    ["note", "weg", "EF", false],
  ]);
  assert.match(items.find((x) => x.words === "Miete")?.place ?? "", /2.*2/);
});

test("TC-EDT-25 the words of a comment read the first child of a choice and no layout inside a word, so a break of a line alone is no change", () => {
  const s = scan(TEXT);
  const from = TEXT.indexOf("<w", TEXT.indexOf("drei") - 20);
  const range = wordRange(s, "w", from, TEXT.indexOf("</expan>"));
  assert.ok(range);
  const marked = readComments({ slot, text: TEXT.replace(TEXT.slice(range.from, range.to), (m) => `<anchor xml:id="start_g9"/>${m}<anchor xml:id="end_g9"/>`), entries: APP.replace("</listApp>", '<app from="#start_g9" to="#end_g9" type="sache"><note xml:lang="de">x</note></app></listApp>'), words });
  assert.ok(marked.items.some((x) => x.words === "drei Ztr"), marked.items.map((x) => x.words).join("|"));
  const inside = TEXT.replace(">Rest</w>", '>\n<anchor xml:id="start_g9"/>\n<hi>Re</hi>\n<choice><sic>s</sic>\n<corr>st</corr></choice>\n<anchor xml:id="end_g9"/>t</w>');
  const part = readComments({ slot, text: inside, entries: APP.replace("</listApp>", '<app from="#start_g9" to="#end_g9" type="sache"><note xml:lang="de">x</note></app></listApp>'), words });
  assert.ok(part.items.some((x) => x.words === "Res"), part.items.map((x) => x.words).join("|"));
  assert.equal(differ("noch klamm", "noch  kla mm"), false);
  assert.equal(differ("noch klamm", "noch klam"), true);
});

test("TC-EDT-25 two comments that begin at one anchor have a key each, so neither takes the words of the other", () => {
  const { items } = read({ entries: APP.replace("</listApp>", '<app from="#start_g2" to="#end_g3" type="sache"><note xml:lang="de">Lang.</note></app></listApp>') });
  assert.equal(new Set(items.map((x) => x.key)).size, 4);
});

test("TC-EDT-25 a search finds every word in texts and commented words, whatever the case and the marks, with kind and person", () => {
  const { items } = read({ notes: [note("n_1", { text: "Größe prüfen" })] });
  assert.deepEqual(matching(items, { query: "GROSSE" }).map((x) => x.key), ["n_1"]);
  assert.deepEqual(matching(items, { query: "miete erde" }).map((x) => x.words), ["Miete"]);
  assert.deepEqual(matching(items, { query: "", type: "sache", person: "AB" }).map((x) => x.words), ["Pastinaken", "Miete"]);
  assert.deepEqual(matching(items, { type: "" }).map((x) => x.key), ["n_1"], "without a kind");
});

test("TC-EDT-25 a note keeps the identifiers of its first and last word, or those of the words around where one has none", () => {
  const at = (/** @type {string} */ id) => TEXT.indexOf(`<w xml:id="${id}"`);
  assert.deepEqual(noteAnchor(scan(TEXT), "w", at("g4"), at("g6")), { from: "g4", to: "g5", near: false });
  const bare = TEXT.replace('<w xml:id="g4">', "<w>");
  const from = bare.indexOf("<w>");
  assert.deepEqual(noteAnchor(scan(bare), "w", from, from + 5), { from: "g3", to: "g5", near: true });
  assert.equal(noteAnchor(scan("<TEI><text><w>a</w></text></TEI>"), "w", 11, 19), null);
});

test("TC-EDT-25 the writer goes to the end of a text once and is read from there", () => {
  assert.equal(signed("Ein Text. ", "AB", " ({writer})"), "Ein Text. (AB)");
  assert.equal(signed("Ein Text. (CD)", "AB", " ({writer})"), "Ein Text. (CD)");
  assert.equal(signed("", "AB", " ({writer})"), "");
  assert.equal(signed("Preis $& hoch", "$1", " ({writer})"), "Preis $& hoch ($1)");
});

test("TC-EDT-25 a missing translation is added behind the first text and the kind changes in its attribute alone", () => {
  const file = '<listApp>\n      <app from="#a" to="#b" type="sache">\n        <note xml:lang="de">Eins.</note>\n      </app>\n</listApp>';
  const entry = { from: file.indexOf("<app"), to: file.indexOf("</app>") + 6 };
  const added = addedText(file, slot, entry, slot.texts[1], "One & two", "\n");
  assert.ok(added);
  assert.equal(file.slice(0, added.from) + added.insert + file.slice(added.to), file.replace("Eins.</note>", 'Eins.</note>\n        <note xml:lang="en">One &amp; two</note>'));
  const typed = changedType(file, slot, entry, "sprache");
  assert.ok(typed);
  assert.equal(file.slice(0, typed.from) + typed.insert + file.slice(typed.to), file.replace("sache", "sprache"));
  const empty = file.replace("Eins.</note>", 'Eins.</note><note xml:lang="en"/>');
  const filled = addedText(empty, slot, { from: entry.from, to: empty.indexOf("</app>") + 6 }, slot.texts[1], "One", "\n");
  assert.ok(filled);
  assert.equal(empty.slice(0, filled.from) + filled.insert + empty.slice(filled.to), empty.replace('<note xml:lang="en"/>', '<note xml:lang="en">One</note>'));
});

const work = (/** @type {any[]} */ notes, /** @type {any} */ more = {}) => ({ .../** @type {any} */ (readWork(null, "a.xml").work), notes, ...more });

test("TC-EDT-25 a note two people changed stays twice, one settled here and written in there is open again, and a settled one both left alone stays settled", () => {
  const base = work([note("n_1", { text: "alt" })]);
  const both = together(base, work([note("n_1", { text: "meins" })]), work([note("n_1", { text: "deins" })]));
  assert.deepEqual(both.notes.map((n) => n.text).sort(), ["deins", "meins"]);
  assert.equal(new Set(both.notes.map((n) => n.id)).size, 2);
  const again = together(base, work([note("n_1", { text: "alt", state: "settled" })]), work([note("n_1", { text: "deins" })]));
  assert.deepEqual(again.notes.map((n) => [n.text, n.state]), [["deins", "open"]]);
  const done = together(base, work([note("n_1", { text: "alt", state: "settled" })]), base);
  assert.deepEqual(done.notes.map((n) => n.state), ["settled"]);
  const seen = together(work([], { passages: [{ id: "a", words: "x" }] }), work([], { passages: [{ id: "a", words: "y" }] }), work([], { passages: [{ id: "a", words: "z" }] }));
  assert.deepEqual(/** @type {any} */ (seen).passages, [{ id: "a", words: "z" }]);
});

/** A folder in memory with one write path, as the browser gives it. @param {Record<string, string>} files */
function memory(files) {
  const hooks = { beforeOpen: () => {}, fail: false };
  let clock = 1;
  /** @type {Record<string, number>} */
  const times = {};
  const handle = (/** @type {string} */ path) => ({
    getFile: async () => new File([files[path]], path, { lastModified: times[path] ?? 1 }),
    async createWritable() {
      hooks.beforeOpen();
      if (hooks.fail) throw new Error("Platte voll");
      let next = "";
      return { write: async (/** @type {any} */ d) => void (next = new TextDecoder().decode(d)), close: async () => void ((files[path] = next), (times[path] = ++clock)), abort: async () => {} };
    },
  });
  const folder = /** @type {any} */ ({
    top: [],
    get: async (/** @type {string} */ path) => (path in files ? { path, handle: handle(path), file: () => handle(path).getFile() } : undefined),
    make: async (/** @type {string} */ path) => ((files[path] ??= ""), handle(path)),
  });
  return { folder, files, hooks, put: (/** @type {string} */ path, /** @type {string} */ text) => ((files[path] = text), (times[path] = ++clock)) };
}
/** What a text says about a note it was made a comment from. @param {any} n @param {boolean} [done] */
const says = (n, done = true) => new Map([[n.id, { done, seen: content(n) }]]);
const stored = (/** @type {string} */ text) => /** @type {any} */ (readWork(text, "a.xml").work).notes;

test("TC-EDT-25 the work file is made with the first note, and a note written there meanwhile, even between reading and writing, stays", async () => {
  const disk = memory({ "b/a.xml": "<TEI/>" });
  assert.equal(workPath("b/a.xml"), "b/a.work.json");
  const notes = createWorkNotes({ folder: disk.folder, path: "b/a.xml", onChange() {}, locks: null });
  await notes.load();
  assert.equal(notes.refusal, "");
  assert.ok(!("b/a.work.json" in disk.files), "reading makes no file");
  await notes.put(note("n_1", { text: "eins" }));
  assert.deepEqual(stored(disk.files["b/a.work.json"]).map((/** @type {any} */ n) => n.id), ["n_1"]);

  // Somebody else adds a note while the stream opens.
  const other = createWorkNotes({ folder: disk.folder, path: "b/a.xml", onChange() {}, locks: null });
  await other.load();
  const theirs = disk.files["b/a.work.json"].replace(/"notes": \[/, `"notes": [${JSON.stringify(note("n_2", { text: "zwei" }))},`);
  let once = true;
  disk.hooks.beforeOpen = () => {
    if (once) disk.put("b/a.work.json", theirs);
    once = false;
  };
  await notes.put(note("n_3", { text: "drei" }));
  assert.deepEqual(stored(disk.files["b/a.work.json"]).map((/** @type {any} */ n) => n.id).sort(), ["n_1", "n_2", "n_3"]);
  assert.equal(notes.notes().length, 3, "the note of the other person shows here as well");
  await other.put(note("n_4"));
  assert.equal(stored(disk.files["b/a.work.json"]).length, 4);
});

test("TC-EDT-25 a write that fails keeps the note in memory and says so, and the next try writes it", async () => {
  const disk = memory({});
  const notes = createWorkNotes({ folder: disk.folder, path: "a.xml", onChange() {}, locks: null });
  await notes.load();
  disk.hooks.fail = true;
  await notes.put(note("n_1"));
  assert.ok(notes.unsaved);
  assert.match(notes.problem, /Platte voll/);
  assert.equal(notes.notes().length, 1);
  disk.hooks.fail = false;
  await notes.retry();
  assert.ok(!notes.unsaved);
  assert.equal(notes.problem, "");
  assert.equal(stored(disk.files["a.work.json"]).length, 1);
});

test("TC-EDT-25 a note that became a comment stays open in the file until the document that holds the comment is saved, and undo opens it again", async () => {
  const disk = memory({});
  const notes = createWorkNotes({ folder: disk.folder, path: "a.xml", onChange() {}, locks: null });
  await notes.load();
  await notes.put(note("n_1"));
  const state = () => stored(disk.files["a.work.json"])[0].state;
  notes.follow(says(note("n_1")));
  assert.equal(notes.notes()[0].state, "settled");
  await notes.put(note("n_2"));
  assert.equal(state(), "open", "the comment is in no file yet");
  await notes.documentSaved();
  assert.equal(state(), "settled");
  notes.follow(says(note("n_1"), false));
  assert.equal(notes.notes()[0].state, "open");
  await notes.put(note("n_3"));
  assert.equal(state(), "settled", "the saved document still holds the comment");
  await notes.documentSaved();
  assert.equal(state(), "open");
});

test("TC-EDT-25 a work file that cannot be read or comes from a newer version stays as it is", async () => {
  for (const text of ["{ kaputt", JSON.stringify({ format: "teicrafter-work", version: 99, document: "a.xml", notes: [] })]) {
    const disk = memory({ "a.work.json": text });
    const notes = createWorkNotes({ folder: disk.folder, path: "a.xml", onChange() {}, locks: null });
    await notes.load();
    assert.notEqual(notes.refusal, "");
    await notes.documentSaved();
    assert.equal(disk.files["a.work.json"], text);
  }
});

/** Two windows on the work file of one document that holds one note. */
async function twoWindows() {
  const disk = memory({});
  const open = async () => {
    const notes = createWorkNotes({ folder: disk.folder, path: "a.xml", onChange() {}, locks: null });
    await notes.load();
    return notes;
  };
  const first = await open();
  await first.put(note("n_1", { text: "alt" }));
  const [mine, hers] = [await open(), await open()];
  return { disk, mine, hers, file: () => stored(disk.files["a.work.json"]).map((/** @type {any} */ n) => `${n.text} ${n.state}`).sort() };
}
const old = note("n_1", { text: "alt" });
const other = note("n_1", { text: "alt und neu", by: "CD" });

test("TC-EDT-25 a note somebody wrote in while it was finished here stays open, also when this window read the file in between", async () => {
  const { mine, hers, file } = await twoWindows();
  await hers.put(other, old);
  mine.follow(says(old));
  await mine.see([{ id: "k", words: "wir" }]);
  await mine.documentSaved();
  assert.deepEqual(file(), ["alt und neu open"]);
  assert.equal(mine.notes()[0].state, "open");
});

test("TC-EDT-25 a form left open over a newer version of its note keeps both", async () => {
  const { mine, hers, file } = await twoWindows();
  await hers.put(other, old);
  await mine.see([{ id: "k", words: "wir" }]);
  await mine.put(note("n_1", { text: "alt und meins" }), old);
  assert.deepEqual(file(), ["alt und meins open", "alt und neu open"]);
});

test("TC-EDT-25 a work file that vanished, was emptied or lost a note is written again with every note", async () => {
  for (const damage of [(/** @type {any} */ files) => delete files["a.work.json"], (/** @type {any} */ files) => (files["a.work.json"] = ""), (/** @type {any} */ files) => (files["a.work.json"] = files["a.work.json"].replace(/"notes": \[[^]*?\n {2}\]/, '"notes": []'))]) {
    const { disk, mine, file } = await twoWindows();
    damage(disk.files);
    assert.ok(!/alt/.test(disk.files["a.work.json"] ?? ""));
    await mine.see([{ id: "k", words: "wir" }]);
    assert.deepEqual(file(), ["alt open"]);
    assert.equal(mine.notes().length, 1);
  }
});

test("TC-EDT-25 undo, redo and reopening by hand never settle a text that is in no comment, nor open what somebody else settled", async () => {
  const redone = await twoWindows();
  redone.mine.follow(says(old));
  redone.mine.follow(says(old, false));
  await redone.mine.put(note("n_1", { text: "umgeschrieben" }), old);
  redone.mine.follow(says(old));
  await redone.mine.documentSaved();
  assert.deepEqual(redone.file(), ["umgeschrieben open"], "redo brings the comment with the former text");

  const undone = await twoWindows();
  undone.mine.follow(says(old));
  undone.mine.follow(says(old, false));
  undone.hers.follow(says(old));
  await undone.hers.documentSaved();
  await undone.mine.see([{ id: "k", words: "wir" }]);
  await undone.mine.see([{ id: "l", words: "wir" }]);
  await undone.mine.documentSaved();
  assert.deepEqual(undone.file(), ["alt settled"], "settled by somebody else");

  const again = await twoWindows();
  again.mine.follow(says(old));
  await again.mine.documentSaved();
  await again.mine.put(old, old);
  assert.deepEqual(again.file(), ["alt open"]);
  assert.equal(again.mine.notes()[0].state, "open", "although its comment stands in the text");
  again.mine.follow(says(old));
  await again.mine.documentSaved();
  assert.deepEqual(again.file(), ["alt settled"], "finished a second time");
});

test("TC-EDT-25 a note put while the turn of a write is given back is written as well", async () => {
  const disk = memory({});
  const locks = { request: async (/** @type {string} */ _name, /** @type {() => Promise<void>} */ job) => (await job(), new Promise((done) => setTimeout(done, 20))) };
  const notes = createWorkNotes({ folder: disk.folder, path: "a.xml", onChange() {}, locks });
  await notes.load();
  const first = notes.put(note("n_1"));
  while (!/n_1/.test(disk.files["a.work.json"] ?? "")) await new Promise((done) => setTimeout(done, 1));
  await new Promise((done) => setTimeout(done, 5));
  await notes.put(note("n_2"));
  await first;
  assert.equal(stored(disk.files["a.work.json"]).length, 2);
  assert.ok(!notes.unsaved);
});

test("TC-EDT-25 a note shows the words that stand at its place now", () => {
  const { items } = read({ text: TEXT.replace(/(<w xml:id="g4">)[^<]*/, "$1ihr"), notes: [note("n_1", { words: "wir" })] });
  assert.equal(items.find((x) => x.key === "n_1")?.words, "ihr");
});

test("TC-EDT-25 of two comments on the same anchors none is deleted in place of the other while the list is behind", () => {
  const twin = '<app from="#start_g1" to="#end_g1" type="sache"><note xml:lang="de">Zwilling.</note></app>';
  const first = '<app xml:id="a_1" from="#start_g3" to="#end_g3" type="sache"><note xml:lang="de">Voran.</note></app>';
  const text = APP.replace("<app ", `${first}\n${twin}\n<app `);
  let state = EditorState.create({ doc: TEXT, extensions: [companionsExtension(() => {})] });
  state = state.update(loadCompanions([companionOf({ name: "garten.app.xml", role: "Kommentare", text })])).state;
  const editor = /** @type {any} */ ({ get state() { return state; }, dispatch: (/** @type {any} */ spec) => (state = state.update(spec).state) });
  const files = createApparatusFiles({ slot, editor, shown: (/** @type {any} */ s) => ({ from: 0, to: s.text.length }), name: () => "garten.xml" });
  const { items } = readComments({ slot, text: state.doc.toString(), entries: files.where().entries.toString(), words });
  const twins = items.filter((x) => items.filter((y) => y.key === x.key).length === 2).sort((a, b) => a.index - b.index);
  assert.equal(twins.length, 2);
  const [front] = items.filter((x) => x.texts[0] === "Voran.");
  files.remove(front.key, front.index, front);
  const left = () => companionsOf(state)[0].doc.toString();
  assert.throws(() => files.remove(twins[0].key, twins[0].index, twins[0]));
  assert.ok(left().includes("Zwilling.") && left().includes("Pastinaken waren"));
});
