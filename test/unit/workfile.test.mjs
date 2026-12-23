// The work file of a document (js/workfile.js, TC-COL-02): reading, merging
// record by record, sections, and how long a check holds.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeState } from "../../docs/core/js/handin.js";
import { addCheck, changesSince, checkState, checksumOf, contentOf, emptyWork, mergeWork, passSection, readWork, sectionAt, sectionSpans, sortFaults, takeSection, writeWork } from "../../docs/core/js/workfile.js";
import { APPARATUS, DOCUMENT, exampleFiles, slots, WORK } from "./handin-example.mjs";

const files = exampleFiles();
const TEXT = files[DOCUMENT];
const work = /** @type {import("../../docs/core/js/workfile.js").Work} */ (readWork(files[WORK], DOCUMENT).work);

/** @param {string} text @param {[string, string][]} pairs */
function edit(text, pairs) {
  let out = text;
  for (const [a, b] of pairs) {
    assert.equal(out.split(a).length, 2, `${a} stands once`);
    out = out.replace(a, () => b);
  }
  return out;
}
const note = (/** @type {string} */ id, /** @type {any} */ more = {}) => ({ id, from: "w2", to: "w3", text: "?", by: "anna", at: "2026-12-22", state: /** @type {const} */ ("open"), ...more });
/** @param {any} mine @param {any} latest @param {any} [base] */
const merged = (mine, latest, base = work) => mergeWork({ base, mine: { ...base, ...mine }, latest: { ...base, ...latest } });

test("a missing file is an empty one, an unreadable one is refused, a later version is only read", () => {
  assert.deepEqual(readWork(null, "a.xml"), { work: emptyWork("a.xml"), readOnly: false, problem: "" });
  assert.equal(readWork("{", "a.xml").problem, "json");
  assert.equal(readWork("[]", "a.xml").problem, "format");
  assert.equal(readWork(JSON.stringify({ ...work, notes: [note("n"), note("n")] }), DOCUMENT).problem, "records");
  const later = readWork(JSON.stringify({ ...work, version: 2, plans: { a: 1 } }), DOCUMENT);
  assert.deepEqual([later.readOnly, later.work?.plans], [true, { a: 1 }]);
});

test("fields nobody here knows survive reading, merging and writing", () => {
  const known = { ...work, plans: { a: 1 }, notes: [note("n1", { colour: "red" })] };
  const read = readWork(writeWork(/** @type {any} */ (known)), DOCUMENT).work;
  assert.deepEqual(read, known);
  const r = merged({ notes: [note("n1", { colour: "red", text: "!" })] }, { notes: [note("n1", { colour: "blue" })] }, known);
  assert.ok(r.ok);
  assert.deepEqual([r.work.notes[0].text, /** @type {any} */ (r.work.notes[0]).colour, r.work.plans], ["!", "blue", { a: 1 }]);
});

test("records come together one by one, and the same field changed by both stops with both values", () => {
  const base = { ...work, notes: [note("n1"), note("n2")] };
  const r = merged({ notes: [note("n1", { text: "mine" }), note("n2"), note("anna-3")] }, { notes: [note("n1", { state: "settled" }), note("berta-4")] }, base);
  assert.ok(r.ok);
  assert.deepEqual(r.work.notes.map((n) => [n.id, n.text, n.state]), [["n1", "mine", "settled"], ["berta-4", "?", "open"], ["anna-3", "?", "open"]]);
  const s = merged({ notes: [note("n1", { text: "mine" })] }, { notes: [note("n1", { text: "theirs" })] }, { ...work, notes: [note("n1")] });
  assert.ok(!s.ok);
  assert.deepEqual(s.stops.map((x) => [x.list, x.id, x.field, x.base, x.mine, x.latest]), [["notes", "n1", "text", "?", "mine", "theirs"]]);
  const gone = merged({ notes: [] }, { notes: [note("n1", { text: "theirs" })] }, { ...work, notes: [note("n1")] });
  assert.ok(!gone.ok && gone.stops[0].mine === null);
});

test("of two persons who take the same free section the first to hand in has it, and the other is told", () => {
  const anna = takeSection(work, "s1", "anna", "2026-12-21");
  const berta = takeSection(work, "s1", "berta", "2026-12-22");
  const r = mergeWork({ base: work, mine: /** @type {any} */ (berta), latest: /** @type {any} */ (anna) });
  assert.ok(r.ok);
  assert.deepEqual([r.work.sections[0].person, r.work.sections[0].since, r.taken], ["anna", "2026-12-21", [{ id: "s1", person: "anna" }]]);
});

test("a section can be taken over, given back and passed on, and only its person passes it on", () => {
  const anna = /** @type {any} */ (takeSection(work, "s1", "anna", "2026-12-21"));
  assert.equal(takeSection(anna, "s1", "anna", "2026-12-22"), null);
  assert.equal(takeSection(anna, "s1", "berta", "2026-12-22")?.sections[0].person, "berta");
  assert.equal(passSection(anna, "s1", "berta", "2026-12-22"), null);
  assert.deepEqual(passSection(anna, "s1", "anna", "2026-12-22"), work);
  assert.equal(passSection(anna, "s1", "anna", "2026-12-22", "clara")?.sections[0].person, "clara");
});

test("a section is an element or the pages from one number to another", () => {
  const text = `<body><pb n="1"/><p xml:id="a">x</p><pb n="2"/><p>y</p><pb n="3"/><p>z</p></body>`;
  const w = { ...emptyWork("a.xml"), sections: [{ id: "p", place: { pages: /** @type {[string, string]} */ (["1", "2"]) } }, { id: "e", place: { element: "a" } }, { id: "none", place: { element: "b" } }] };
  const spans = sectionSpans(text, w);
  assert.deepEqual(spans.map((s) => [s.section.id, text.slice(s.from, s.to)]), [["p", `<pb n="1"/><p xml:id="a">x</p><pb n="2"/><p>y</p>`], ["e", `<p xml:id="a">x</p>`]]);
  assert.equal(sectionAt(spans, text.indexOf(">x<") + 1)?.id, "e");
  assert.equal(sectionAt(spans, text.indexOf(">y<") + 1)?.id, "p");
  assert.equal(sectionAt(spans, text.indexOf(">z<") + 1), null);
});

const whatText = /** @type {const} */ ({ kind: "document", id: "" });
const readings = { words: true };
const names = { elements: ["persName"] };
/** @param {Record<string, string | null>} f @param {any} respect @param {any} [what] @param {any} [w] */
const content = (f, respect, what = whatText, w = work) => contentOf({ files: f, main: DOCUMENT, what, respect, work: w, ...slots }) ?? assert.fail("no content");
const sum = async (/** @type {Parameters<typeof content>} */ ...a) => checksumOf(content(...a));

test("after a merge a document never shows as checked when it holds a change of the other side that nobody checked", async () => {
  // Anna checks the text as she has it. Berta changed another word meanwhile and handed in first.
  const checked = addCheck(work, { id: "anna-1", who: "anna", at: "2026-12-22", what: whatText, respect: "readings", state: "checked", commit: "c0", checksum: await sum(files, readings) });
  assert.equal(checked.refused, "");
  assert.equal(checkState(checked.work, whatText, "readings", await sum(files, readings)).state, "checked");
  const mine = { ...files, [WORK]: writeWork(checked.work) };
  const latest = { ...files, [DOCUMENT]: edit(TEXT, [[">karl<", ">Karl<"]]) };
  const r = mergeState({ document: DOCUMENT, workPath: WORK, base: files, mine, latest, person: "anna", slots });
  assert.ok(r.ok);
  const after = readWork(r.files[WORK], DOCUMENT).work;
  assert.ok(after);
  assert.equal(after.checks.length, 1);
  const now = content(r.files, readings, whatText, after);
  assert.equal(checkState(after, whatText, "readings", await checksumOf(now)).state, "changed");
  assert.deepEqual(changesSince(content(files, readings), now), [{ key: "word w3", before: `["karl","Karl"]`, after: `["Karl","Karl"]` }]);
  // A section the change does not touch stays checked.
  const [one, three] = [{ kind: "section", id: "s1" }, { kind: "section", id: "s3" }];
  assert.notEqual(await sum(files, readings, one), await sum(r.files, readings, one));
  assert.equal(await sum(files, readings, three), await sum(r.files, readings, three));
});

test("a fault that came with the data is taken along by a deliberate step, and only a new one blocks a check", () => {
  const known = { ...work, faults: [{ id: "pointer|start_9" }] };
  const check = { id: "anna-1", who: "anna", at: "2026-12-22", what: whatText, respect: "readings", state: "checked", commit: "c0", checksum: "0" };
  assert.deepEqual(sortFaults(known, ["pointer|start_9", "id|w3"]), { known: ["pointer|start_9"], fresh: ["id|w3"] });
  const fresh = addCheck(known, check, { found: ["pointer|start_9", "id|w3"], taken: ["pointer|start_9", "id|w3"] });
  assert.deepEqual([fresh.refused, fresh.faults, fresh.work.checks.length], ["fresh", ["id|w3"], 0]);
  assert.deepEqual([addCheck(known, check, { found: ["pointer|start_9"] }).refused, addCheck(known, check, { found: ["pointer|start_9"] }).faults], ["known", ["pointer|start_9"]]);
  const taken = addCheck(known, check, { found: ["pointer|start_9"], taken: ["pointer|start_9"] });
  assert.deepEqual([taken.refused, taken.work.checks[0].faults], ["", ["pointer|start_9"]]);
  // A fault that was repaired is not asked about any more.
  assert.equal(addCheck(known, check).refused, "");
});

test("a new link of a name leaves the checked words as they were, and the check of the names sees it", async () => {
  const karl = `<w xml:id="w3" lemma="Karl">karl</w>`;
  const linked = { ...files, [DOCUMENT]: edit(TEXT, [[karl, `<persName key="k1">${karl}</persName>`]]) };
  assert.equal(await sum(files, readings), await sum(linked, readings));
  assert.deepEqual(changesSince(content(files, names), content(linked, names)), [{ key: "", before: null, after: JSON.stringify([`["persName",false,["key","k1"]]`, "w3"]) }]);
});

test("white space, the writing of a tag and the anchors of a comment do not end a check, a changed reading does", async () => {
  const same = { ...files, [DOCUMENT]: edit(TEXT, [[`<w xml:id="w3" lemma="Karl">karl</w>`, `\n        <w  lemma='Karl' xml:id="w3">ka<anchor xml:id="start_7"/>rl</w>`]]) };
  assert.equal(await sum(files, readings), await sum(same, readings));
  assert.notEqual(await sum(files, readings), await sum({ ...files, [DOCUMENT]: edit(TEXT, [[`lemma="Karl"`, `lemma="Carl"`]]) }, readings));
  assert.notEqual(await sum(files, { whole: true }), await sum(same, { whole: true }));
});

test("the check of a comment ends with its text and with the words it refers to outside its passage", async () => {
  const entries = { entries: true };
  const what = { kind: "entry", id: "app_2" };
  const w = { ...work, places: [{ id: "p1", entry: "app_2", from: "w13", to: "w14" }] };
  const before = await sum(files, entries, what, w);
  assert.equal(await sum({ ...files, [DOCUMENT]: edit(TEXT, [[">karl<", ">Karl<"]]) }, entries, what, w), before);
  const other = { ...files, [DOCUMENT]: edit(TEXT, [[">den<", ">dem<"]]) };
  assert.notEqual(await sum(other, entries, what, w), before);
  assert.deepEqual(changesSince(content(files, entries, what, w), content(other, entries, what, w)).map((c) => c.key), ["place p1"]);
  assert.notEqual(await sum({ ...files, [APPARATUS]: edit(files[APPARATUS], [["The sign is an initial.", "The sign is a letter."]]) }, entries, what, w), before);
});

test("what cannot be read or is not there has no content, so no check of it can hold", () => {
  const none = (/** @type {any} */ f, /** @type {any} */ what = whatText) => contentOf({ files: f, main: DOCUMENT, what, respect: readings, work, ...slots });
  assert.equal(none({ ...files, [DOCUMENT]: "<p>" }), null);
  assert.equal(none(files, { kind: "section", id: "s9" }), null);
  assert.equal(none({ ...files, [DOCUMENT]: null }), null);
});

// What an independent reading of the work file found (journal, 2026-12-22).
test("a stop of the work file is settled by a decision for the versions shown", () => {
  const base = { ...work, notes: [note("n1"), note("n2")] };
  const mine = { ...base, notes: [note("n1", { text: "mine", from: "w1" })] };
  const latest = { ...base, notes: [note("n1", { text: "theirs", to: "w4", from: "w2" }), note("n2", { text: "changed" })] };
  const run = (/** @type {any} */ decisions, /** @type {any} */ theirs = latest) => mergeWork({ base, mine, latest: theirs, decisions });
  const r = run({});
  assert.ok(!r.ok);
  assert.deepEqual(r.stops.map((s) => [s.id, s.field, s.choice]), [["n1", "from to", true], ["n1", "text", true], ["n2", "", true]]);
  const choose = (/** @type {string} */ side) => Object.fromEntries(r.stops.map((s) => [s.key, side]));
  const [m, l] = [run(choose("mine")), run(choose("latest"))];
  assert.deepEqual([m.ok && m.work.notes.map((n) => [n.id, n.text]), l.ok && l.work.notes.map((n) => [n.id, n.text])], [[["n1", "mine"]], [["n1", "theirs"], ["n2", "changed"]]]);
  assert.ok(!run(choose("mine"), { ...latest, notes: [note("n1", { text: "later" }), latest.notes[1]] }).ok);
  // The two ends of a passage are decided together.
  const both = mergeWork({ base, mine: { ...base, notes: [note("n1", { from: "w1" }), note("n2")] }, latest: { ...base, notes: [note("n1", { from: "w3", to: "w4" }), note("n2")] } });
  assert.deepEqual(both.ok ? [] : both.stops.map((s) => [s.field, s.mine, s.latest]), [["from to", { from: "w1", to: "w3" }, { from: "w3", to: "w4" }]]);
  // A passage only one side changed is no question, whatever else the other changed.
  const alone = mergeWork({ base, mine: { ...base, notes: [note("n1", { text: "mine" }), note("n2")] }, latest: { ...base, notes: [note("n1", { from: "w3", to: "w4" }), note("n2")] } });
  assert.deepEqual(alone.ok && [alone.work.notes[0].text, alone.work.notes[0].from, alone.work.notes[0].to], ["mine", "w3", "w4"]);
  // One end changed by each side: together they could run backwards.
  const long = { ...base, notes: [note("n1", { from: "w3", to: "w10" })] };
  const ends = mergeWork({ base: long, mine: { ...base, notes: [note("n1", { from: "w9", to: "w10" })] }, latest: { ...base, notes: [note("n1", { from: "w3", to: "w4" })] } });
  assert.deepEqual(ends.ok ? [] : ends.stops.map((s) => [s.field, s.mine, s.latest]), [["from to", { from: "w9", to: "w10" }, { from: "w3", to: "w4" }]]);
});

test("the check made last counts by its time, and one that rejects is no check passed", () => {
  const check = (/** @type {string} */ id, /** @type {string} */ at, /** @type {string} */ state) => ({ id, who: id, at, what: whatText, respect: "readings", state, commit: "c0", checksum: "0" });
  const [ten, eleven] = [check("anna", "2026-12-22T10:00:00Z", "checked"), check("berta", "2026-12-22T11:00:00Z", "rejected")];
  // A merge puts the records of the others first.
  const r = merged({ checks: [ten] }, { checks: [eleven] });
  assert.ok(r.ok);
  assert.deepEqual(r.work.checks.map((c) => c.id), ["berta", "anna"]);
  const now = checkState(r.work, whatText, "readings", "0");
  assert.deepEqual([now.state, now.check?.who], ["rejected", "berta"]);
  assert.equal(checkState(r.work, whatText, "readings", "1").state, "changed");
  assert.equal(checkState({ ...work, checks: [eleven, check("clara", "2026-12-22T13:30:00+02:00", "checked")] }, whatText, "readings", "0").state, "checked");
});

/** The files with a comment around a word. @param {string} word @param {string} [inside] @param {string} [text] */
const commented = (word, inside = word, text = "Neu.") => ({
  ...files,
  [DOCUMENT]: edit(TEXT, [[word, `<anchor xml:id="start_70"/>${inside}<anchor xml:id="end_70"/>`]]),
  [APPARATUS]: edit(files[APPARATUS], [["</listApp>", `<app from="#start_70" to="#end_70"><note>${text}</note></app></listApp>`]]),
});

test("the check of a comment ends when it moves to another word or its own word changes", async () => {
  const [karl, nizza] = [`<w xml:id="w3" lemma="Karl">karl</w>`, `<w xml:id="w13" lemma="Nizza">Nizza</w>`];
  const what = { kind: "entry", id: "start_70" };
  const entries = { entries: true };
  const before = commented(karl);
  for (const other of [commented(nizza), commented(karl, karl.replace(">karl<", ">otto<"))]) {
    assert.notEqual(await sum(before, entries, what), await sum(other, entries, what));
    assert.notEqual(await sum(before, entries), await sum(other, entries));
  }
  assert.equal(await sum(before, entries, what), await sum({ ...before, [DOCUMENT]: edit(before[DOCUMENT], [[">Nizza<", ">Nitza<"]]) }, entries, what));
});

test("the check of all of a section ends through a comment on it and not through one on another", async () => {
  const nizza = `<w xml:id="w13" lemma="Nizza">Nizza</w>`;
  const [one, three] = [{ kind: "section", id: "s1" }, { kind: "section", id: "s3" }];
  const [before, after] = [commented(nizza), commented(nizza, nizza, "Anders.")];
  assert.equal(await sum(before, { whole: true }, one), await sum(after, { whole: true }, one));
  assert.notEqual(await sum(before, { whole: true }, three), await sum(after, { whole: true }, three));
});

test("comments and the places they name are read in an edition without word elements", () => {
  const f = commented(`<w xml:id="w3" lemma="Karl">karl</w>`);
  const w = { ...work, places: [{ id: "p1", entry: "start_70", from: "w13", to: "w14" }] };
  const c = contentOf({ files: f, main: DOCUMENT, what: { kind: "entry", id: "start_70" }, respect: { entries: true }, work: w, words: null, apparatus: slots.apparatus });
  assert.deepEqual(c?.map((x) => x.key), ["entry start_70", "passage start_70", "place p1"]);
});
