// The changes of a register entry that reach every document: what is written
// in a link (js/registerchange.js), an entry taken out of its file
// (js/register.js), and several files written as one step (js/together.js).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { diskState } from "../../docs/core/js/files.js";
import { createFolderReader } from "../../docs/core/js/folderreader.js";
import { linkElements } from "../../docs/core/js/linkhistory.js";
import { entryKey, removeEntry } from "../../docs/core/js/register.js";
import { changed, identifierProblem, linksTo, linksWithoutKind, namesTheSame, relinkChanges } from "../../docs/core/js/registerchange.js";
import { writeTogether } from "../../docs/core/js/together.js";
import { createUnfinished } from "../../docs/core/js/unfinished.js";
import edition from "../editions/register/edition/edition.js";

const names = /** @type {any} */ (edition).registers.names;
const REGISTER = readFileSync(new URL("../editions/register/data/register.json", import.meta.url), "utf8");
const FORMS = [{ element: "rs", attribute: "ref", fixed: {} }, { element: "ref", attribute: "target", fixed: {} }];
const QUESTION = { names: ["rs", "ref"], attributes: ["ref", "target", "type"] };

/** The text with every link to an entry naming another, and whether it reads as it should. @param {string} text @param {[string, string]} a @param {[string, string]} b */
function rename(text, a, b, r = names) {
  const [from, to] = [a, b].map(([kind, id]) => ({ kind, id }));
  const elements = linkElements(text, QUESTION);
  const next = changed(text, relinkChanges(text, linksTo(elements, r, FORMS, entryKey(from.kind, from.id)), { r, forms: FORMS, from, to }));
  return { next, right: namesTheSame(elements, linkElements(next, QUESTION), { register: "names", registers: { names: r }, forms: () => FORMS, from, to }) };
}

test("a new identifier replaces only the pointer in the links to the entry of that kind, whatever stands around it", () => {
  const text = `<p><rs ref=' A&#x2D;1'  type="person">a</rs> <rs type="place" ref="A-1">b</rs> <ref target="A-10 A-1\n C" type="person">c</ref> <!-- <rs type="person" ref="A-1"/> --> A-1 <rs type="person" ref="A-10">d</rs></p>`;
  const { next, right } = rename(text, ["person", "A-1"], ["person", "Ä&2"]);
  assert.equal(right, true);
  assert.equal(next, text.replace("A&#x2D;1", "Ä&amp;2").replace("A-10 A-1\n", "A-10 Ä&amp;2\n"));
});

test("a new kind is written into the attribute of the kind, and a link of a second entry refuses it", () => {
  const { next, right } = rename(`<p><rs type="person" ref="A">a</rs></p>`, ["person", "A"], ["place", "A"]);
  assert.deepEqual([next, right], [`<p><rs type="place" ref="A">a</rs></p>`, true]);
  assert.equal(rename(`<p><rs type="person" ref="A B">a</rs></p>`, ["person", "A"], ["place", "A"]).right, false);
});

test("a link that names both entries keeps one pointer after they are put together", () => {
  const { next, right } = rename(`<p><rs type="person" ref="A C B">a</rs></p>`, ["person", "A"], ["person", "B"]);
  assert.deepEqual([next, right], [`<p><rs type="person" ref="B C">a</rs></p>`, true]);
  assert.equal(rename(`<rs type="person" ref="D&#x20;\n B\n A &#65; E"/>`, ["person", "A"], ["person", "B"]).next, `<rs type="person" ref="D&#x20;\n B E"/>`);
});

test("an identifier with spaces is one pointer, alone and where another register of the attribute allows them", () => {
  const spaced = { ...names, spacedIds: true };
  const { next, right } = rename(`<p><rs type="person" ref=" Bertha&#x20;Probe ">a</rs> <rs type="person" ref="Bertha">b</rs></p>`, ["person", "Bertha Probe"], ["person", "Berta P."], spaced);
  assert.deepEqual([next, right], [`<p><rs type="person" ref=" Berta P. ">a</rs> <rs type="person" ref="Bertha">b</rs></p>`, true]);
  assert.equal(identifierProblem(spaced, "Berta P."), "");
  assert.notEqual(identifierProblem(spaced, "Berta\u00a0P."), "");
  // The value holds one identifier for both registers, so its first word is no link to the entry of that name.
  const forms = [{ ...FORMS[0], registers: [names, spaced] }];
  const elements = linkElements(`<rs type="person" ref="Bertha Probe"/>`, QUESTION);
  assert.deepEqual(linksTo(elements, names, forms, entryKey("person", "Bertha")), []);
});

test("a link that names the identifier without a kind the register knows is found, so nobody deletes the entry it may mean", () => {
  const elements = linkElements(`<p><rs ref="A">a</rs> <rs type="persn" ref="A">b</rs> <rs type="person" ref="A">c</rs> <rs ref="B">d</rs></p>`, QUESTION);
  assert.deepEqual(linksWithoutKind(elements, names, FORMS, "A").map((e) => e.text), ["a", "b"]);
  const other = { ...names, kinds: { ...names.kinds, values: [{ value: "persn", label: "" }] } };
  assert.deepEqual(linksWithoutKind(elements, names, FORMS, "A", [names, other]).map((e) => e.text), ["a"]);
});

test("an identifier a reference cannot be written with is refused", () => {
  assert.equal(identifierProblem(names, "Anna_2"), "");
  for (const id of ["", "a b", "https://example.org/x"]) assert.notEqual(identifierProblem(names, id), "");
});

test("an entry is taken out with its comma and nothing else, wherever it stands in the list", () => {
  const entry = (/** @type {string} */ id) => `    {"type": "person", "target": "${id}", "label": "L ${id}"}`;
  const file = (/** @type {string[]} */ ids, nl = "\r\n") => `{${nl}  "entries": [${nl}${ids.map(entry).join(`,${nl}`)}${nl}  ],${nl}  "note": "[A, B]"${nl}}${nl}`;
  for (const [i, id] of ["A", "B", "C"].entries()) assert.equal(removeEntry(file(["A", "B", "C"]), names, "person", id), file(["A", "B", "C"].filter((_, k) => k !== i)));
  assert.deepEqual(JSON.parse(removeEntry(file(["A"]), names, "person", "A")), { entries: [], note: "[A, B]" });
  assert.throws(() => removeEntry(REGISTER, names, "place", "Anna_Muster"), /Anna_Muster/);
  // The person and the place of one identifier are two entries.
  assert.equal(JSON.parse(removeEntry(REGISTER, names, "place", "Musterstadt")).entries.at(-1).label, "Hans von Musterstadt");
});

const bytes = (/** @type {string} */ s) => new TextEncoder().encode(s);
/** A file on a disk held in memory. @param {string} name @param {string} text */
function disk(name, text) {
  const file = { text, mtime: 1, fail: "", writes: 0, allowed: true };
  const handle = {
    name,
    queryPermission: async () => (file.allowed ? "granted" : "denied"),
    requestPermission: async () => (file.allowed ? "granted" : "denied"),
    getFile: async () => new File([file.text], name, { lastModified: file.mtime }),
    createWritable: async () => {
      let pending = "";
      return {
        write: async (/** @type {any} */ data) => void (pending = new TextDecoder().decode(data)),
        close: async () => {
          if (file.fail === "always" || (file.fail === "back" && pending === text)) throw new Error("disk full");
          file.writes++;
          file.mtime++;
          file.text = file.fail === "torn" ? pending.slice(0, 2) : pending;
          if (file.fail === "torn") throw new Error("torn");
        },
        abort: async () => {},
      };
    },
  };
  return { file, handle, job: async (/** @type {string} */ after) => ({ name, handle, seen: await diskState(1, bytes(text)), before: bytes(text), after: bytes(after) }) };
}

test("several files are written, all of them or none", async () => {
  const [a, b, c] = ["a", "b", "c"].map((n) => disk(`${n}.xml`, `old ${n}`));
  const jobs = async () => [await a.job("new a"), await b.job("new b"), await c.job("new c")];
  const texts = () => [a, b, c].map((x) => x.file.text);
  // Changed on disk meanwhile: named, and no file is touched.
  c.file.text = "other";
  let r = await writeTogether(await jobs());
  assert.equal(r.ok, false);
  assert.match(/** @type {any} */ (r).reason, /c\.xml/);
  assert.deepEqual([a.file.writes, b.file.writes], [0, 0]);
  c.file.text = "old c";
  // One file cannot be written: the ones before it have their bytes again.
  c.file.fail = "always";
  r = await writeTogether(await jobs());
  assert.equal(r.ok, false);
  assert.deepEqual(/** @type {any} */ (r).left, []);
  assert.deepEqual(texts(), ["old a", "old b", "old c"]);
  assert.equal(r.states.size, 3);
});

test("a file that cannot take its earlier bytes again, or holds others, is named and left alone", async () => {
  const [a, b, c] = ["a", "b", "c"].map((n) => disk(`${n}.xml`, `old ${n}`));
  a.file.fail = "back";
  c.file.fail = "torn";
  const r = await writeTogether([await a.job("new a"), await b.job("new b"), await c.job("new c")]);
  assert.equal(r.ok, false);
  assert.deepEqual(/** @type {any} */ (r).left.map((/** @type {any} */ f) => f.name).sort(), ["a.xml", "c.xml"]);
  assert.deepEqual([a.file.text, b.file.text, c.file.text], ["new a", "old b", "ne"]);
});

test("a disk that no longer answers ends the step in time, and every file it left in doubt is named", async () => {
  const [a, b] = ["a", "b"].map((n) => disk(`${n}.xml`, `old ${n}`));
  const jobs = [await a.job("new a"), await b.job("new b")];
  const never = () => new Promise(() => {});
  jobs[1].handle.createWritable = /** @type {any} */ (async () => {
    for (const j of jobs) j.handle.getFile = /** @type {any} */ (never);
    return { write: never, close: never, abort: never };
  });
  const r = await writeTogether(jobs, { limit: 40 });
  assert.equal(r.ok, false);
  assert.deepEqual(/** @type {any} */ (r).left.map((/** @type {any} */ f) => f.name).sort(), ["a.xml", "b.xml"]);
});

test("all files are written and their new states are told", async () => {
  const [a, b] = ["a", "b"].map((n) => disk(`${n}.xml`, `old ${n}`));
  const jobs = [await a.job("new a"), await b.job("new b")];
  const r = await writeTogether(jobs);
  assert.equal(r.ok, true);
  assert.deepEqual([a.file.text, b.file.text], ["new a", "new b"]);
  assert.equal(r.states.get(jobs[0].handle), await diskState(a.file.mtime, bytes("new a")));
});

test("where the list of the folder could not be read, no document is known and the reason is told", async () => {
  const files = { top: ["a.xml"], get: async () => undefined, xmlIn: async () => ["a.xml"], pathOf: async () => "a.xml" };
  const reader = createFolderReader(/** @type {any} */ ({ spawn: () => null, reading: {}, folder: () => ({ key: "folder:1/", files, documents: [], unread: ["index.json"] }), own: () => "", doc: () => "", question: () => null }));
  assert.deepEqual(await reader.everything(), { documents: [], unread: ["index.json"] });
});

test("a step broken off leaves a mark by which its folder is known, until every file is written or none is", async () => {
  const [a, b] = ["a.xml", "b.json"].map((n) => disk(n, `old ${n}`));
  const store = new Map();
  const unfinished = createUnfinished({ get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) });
  const folder = /** @type {any} */ ({ get: async (/** @type {string} */ path) => ({ file: [a, b][path === "a.xml" ? 0 : 1].handle.getFile }) });
  const step = { register: "names", name: "Anna", from: { kind: "person", id: "A" }, to: { kind: "person", id: "B" } };
  const begin = async () => unfinished.begin(step, [await a.job("new a"), await b.job("new b")]);
  const id = await begin();
  assert.ok(id);
  unfinished.end(id);
  a.file.text = "new a";
  assert.deepEqual(await unfinished.left(folder), [], "a step that ended is none broken off");
  a.file.text = "old a.xml";
  await begin();
  assert.deepEqual(await unfinished.left(/** @type {any} */ ({ get: async () => undefined })), [], "another folder");
  a.file.text = "new a";
  assert.deepEqual(await unfinished.left(folder), [{ ...step, done: 1, all: 2, last: false }]);
  a.file.text = "edited since";
  assert.equal((await unfinished.left(folder)).length, 1, "a file edited since still has the others behind it");
  a.file.text = "old a.xml";
  assert.deepEqual(await unfinished.left(folder), [], "another copy that was never changed");
  b.file.text = "new b";
  assert.equal((await unfinished.left(folder))[0].last, true, "the register alone was written, by a write that ended late");
  a.file.text = "new a";
  b.file.text = "new b";
  assert.deepEqual(await unfinished.left(folder), []);
  b.file.text = "old b.json";
  assert.equal((await unfinished.left(folder)).length, 1, "the copies seen between take nothing from the one half done");
  assert.equal(await createUnfinished({ get: () => null, set: () => {} }).begin(step, []), "", "a browser that keeps nothing says so");
});
