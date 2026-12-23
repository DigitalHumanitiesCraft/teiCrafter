// The companion documents of a document as text and as editor state
// (TC-EDT-15): which files the includes of a document name, which of several
// chosen files is the document, the document with its companions in place and
// where each of its lines comes from, and the edits of a companion in the one
// undo history of the document. The wiring is checked in
// test/browser/companions.test.mjs.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { companionEdit, companionOf, companionsExtension, companionsOf, companionText, loadCompanions } from "../../docs/core/js/companions.js";
import { createCrossFiles } from "../../docs/core/js/crossfiles.js";
import { crossFileFindings, derivedNames, includesOf, inPlace, isBareName, locate, renamedIncludes, rootOf } from "../../docs/core/js/includes.js";
import { mainOf, matchCompanions } from "../../docs/core/js/files.js";
import { workingState } from "../../docs/core/js/state.js";
import { pointerTargets, referenceProblems } from "../../docs/core/js/tei.js";
import { EditorState, history, undo, redo } from "../../docs/core/vendor/codemirror/codemirror.js";

const XI = 'xmlns:xi="http://www.w3.org/2001/XInclude"';
const BOOK = `<TEI xmlns="http://www.tei-c.org/ns/1.0" ${XI}>\n<teiHeader/>\n<xi:include href="b.facs.xml"/>\n<text><body><pb facs="#p1"/></body></text>\n<xi:include href="b.app.xml"></xi:include>\n</TEI>\n`;
const FACS = `<?xml version="1.0" encoding="UTF-8"?>\n<facsimile xmlns="http://www.tei-c.org/ns/1.0">\n<surface xml:id="p1"/>\n</facsimile>\n`;
const APP = `<standOff xmlns="http://www.tei-c.org/ns/1.0"/>`;

test("an include names a companion only by a bare file name in the XInclude namespace, whatever its prefix", () => {
  assert.deepEqual(includesOf(BOOK).includes.map((i) => i.href), ["b.facs.xml", "b.app.xml"]);
  // The range covers the whole element, also one with an end tag.
  const [, app] = includesOf(BOOK).includes;
  assert.equal(BOOK.slice(app.from, app.to), '<xi:include href="b.app.xml"></xi:include>');
  assert.deepEqual(includesOf('<a xmlns:x="http://www.w3.org/2001/XInclude"><x:include href="c.xml"/></a>').includes.map((i) => i.href), ["c.xml"]);
  // Another namespace, or none, names no include.
  assert.deepEqual(includesOf('<a xmlns:xi="urn:other"><xi:include href="c.xml"/></a>').includes, []);
  assert.deepEqual(includesOf('<a><include href="c.xml"/></a>').includes, []);
  for (const href of ["../c.xml", "sub/c.xml", "https://example.org/c.xml", "c.txt", ".c.xml", "c.xml#x", "C:\\c.xml"]) {
    assert.equal(isBareName(href), false, href);
    assert.deepEqual(includesOf(`<a ${XI}><xi:include href="${href}"/></a>`).refused, [href]);
  }
  assert.deepEqual(includesOf(`<a ${XI}><xi:include href="c.xml" xpointer="x"/><xi:include href="d.xml" parse="text"/></a>`).refused, ["c.xml", "d.xml"]);
});

test("the companions are found beside the document by the names it gives, by the role of their first element, and every file that does not become one is named", () => {
  const roles = { facsimile: "Faksimile", standOff: "Apparat" };
  const { found, notes } = matchCompanions(BOOK, [{ name: "b.app.xml", text: APP }, { name: "b.facs.xml", text: FACS }, { name: "other.xml", text: "<TEI/>" }], roles);
  assert.deepEqual(found.map((f) => [f.file.name, f.role]), [["b.facs.xml", "Faksimile"], ["b.app.xml", "Apparat"]]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /other\.xml wurde mit ausgewählt/);
  const missing = matchCompanions(BOOK, [{ name: "b.facs.xml", text: "<TEI/>" }, { name: "b.app.xml", error: "Status 404" }], roles);
  assert.deepEqual(missing.found, []);
  assert.match(missing.notes.join(" "), /b\.facs\.xml beginnt mit <TEI>/);
  assert.match(missing.notes.join(" "), /b\.app\.xml wurde nicht geöffnet: Status 404/);
  assert.match(matchCompanions(BOOK, [], roles).notes.join(" "), /nennt die Begleitdatei b\.facs\.xml, die nicht mit ihm geöffnet wurde/);
  assert.equal(rootOf(FACS), "facsimile");
});

test("of several files chosen together the document is the one that names the others and that none names", () => {
  assert.equal(mainOf([{ name: "b.facs.xml", text: FACS }, { name: "b.xml", text: BOOK }, { name: "b.app.xml", text: APP }]), 1);
  assert.equal(mainOf([{ name: "x.xml", text: "<TEI/>" }]), 0);
  assert.equal(mainOf([{ name: "x.xml", text: "<TEI/>" }, { name: "y.xml", text: "<TEI/>" }]), -1);
  assert.equal(mainOf([{ name: "b.xml", text: BOOK }, { name: "c.xml", text: BOOK }, { name: "b.facs.xml", text: FACS }]), -1);
});

test("the document with its companions in place leaves out their prologs, keeps an include whose companion is missing, and locates each line in its file", () => {
  const placed = inPlace(BOOK, new Map([["b.facs.xml", FACS]]));
  assert.equal(
    placed.text,
    `<TEI xmlns="http://www.tei-c.org/ns/1.0" ${XI}>\n<teiHeader/>\n<facsimile xmlns="http://www.tei-c.org/ns/1.0">\n<surface xml:id="p1"/>\n</facsimile>\n\n<text><body><pb facs="#p1"/></body></text>\n<xi:include href="b.app.xml"></xi:include>\n</TEI>\n`,
  );
  const lines = placed.text.split("\n");
  // The line of each finding names the file and the line it stands in there.
  assert.deepEqual(placed.origin(2), { file: "", line: 2 });
  assert.equal(lines[3 - 1], '<facsimile xmlns="http://www.tei-c.org/ns/1.0">');
  assert.deepEqual(placed.origin(3), { file: "b.facs.xml", line: 2 });
  assert.deepEqual(placed.origin(4), { file: "b.facs.xml", line: 3 });
  assert.equal(lines[7 - 1], '<text><body><pb facs="#p1"/></body></text>');
  assert.deepEqual(placed.origin(7), { file: "", line: 4 });
  assert.deepEqual(placed.origin(9), { file: "", line: 6 });
  // Without companions the text stays as it is.
  assert.equal(inPlace(BOOK, new Map()).text, BOOK);
});

test("an edit of a companion is one step of the undo history of the document, and its line endings stay those of its file", () => {
  const changes = /** @type {any[]} */ ([]);
  let state = EditorState.create({ doc: BOOK, extensions: [history(), companionsExtension((_s, c) => changes.push(...c))] });
  const run = (/** @type {any} */ spec) => (state = state.update(spec).state);
  const crlf = FACS.replace(/\n/g, "\r\n");
  run(loadCompanions([companionOf({ name: "b.facs.xml", role: "Faksimile", text: crlf })]));
  const [facs] = companionsOf(state);
  assert.equal(companionText(facs), crlf, "a CRLF file is held as it was read");
  // Positions count a line break as one, as in the text with LF breaks, as positions of the document do.
  const at = facs.doc.toString().indexOf("p1");
  assert.notEqual(at, crlf.indexOf("p1"));
  run({ effects: companionEdit(facs, [{ from: at, to: at + 2, insert: "p9" }]) });
  assert.equal(companionText(companionsOf(state)[0]), crlf.replace("p1", "p9"));
  assert.equal(state.sliceDoc(), BOOK, "the document is not touched");
  const command = (/** @type {typeof undo} */ c) => c({ state, dispatch: (tr) => (state = tr.state) });
  assert.ok(command(undo));
  assert.equal(companionText(companionsOf(state)[0]), crlf);
  assert.ok(command(redo));
  assert.equal(companionText(companionsOf(state)[0]), crlf.replace("p1", "p9"));
  // Loading companions is no step of the history: one undo takes back the edit, and nothing is left after it.
  assert.ok(command(undo));
  assert.equal(command(undo), false);
  assert.equal(companionsOf(state).length, 1);
});

test("the slot names the roles of companions by the first element, and an edition without it opens one file", async () => {
  const { readFileSync } = await import("node:fs");
  const { checkEdition, withDefaults } = await import("../../docs/core/js/edition-check.js");
  const schema = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(checkEdition({ name: "x", companions: { roles: { facsimile: "Faksimile", standOff: "Apparat" } } }, schema), []);
  const problems = checkEdition({ name: "x", companions: { roles: { facsimile: "" }, open: true } }, schema);
  assert.deepEqual(problems.map((p) => p.slot).sort(), ["companions.open", "companions.roles.facsimile"]);
  assert.deepEqual(checkEdition({ name: "x", companions: {} }, schema).map((p) => p.slot), ["companions.roles"]);
  assert.equal(withDefaults({ name: "x" }).companions, null);
});

test("the files of a document name an include given twice, an identifier declared in two files, and a pointer of a companion that names nothing among them", () => {
  const book = BOOK.replace("<text>", '<anchor xml:id="a1"/><xi:include href="b.app.xml"/><text>');
  const app = '<standOff xmlns="http://www.tei-c.org/ns/1.0">\n<note target="#a1 #a2" corresp="#p1"/>\n<note xml:id="p1" ana="#x"/>\n</standOff>';
  const findings = crossFileFindings(book, [{ name: "b.facs.xml", text: FACS }, { name: "b.app.xml", text: app }], (pointer) => pointer === "#x");
  assert.deepEqual(
    findings.map((f) => [f.file, f.message]),
    [
      ["", "Das Dokument nennt die Begleitdatei b.app.xml zweimal. Die Prüfung liest sie nur an der ersten Stelle."],
      ["b.app.xml", "Die Kennung p1 steht in b.facs.xml, b.app.xml, also in mehr als einer Datei des Dokuments."],
      ["b.app.xml", "b.app.xml, Zeile 2: #a2 in @target nennt nichts im Dokument und seinen Begleitdateien. Das hinterlässt auch ein Speichern, das nach dieser Datei und vor dem Dokument abbrach."],
    ],
  );
  // The companion named twice stands in place once.
  assert.equal(inPlace(book, new Map([["b.app.xml", app]])).text.split("<standOff").length, 2);
  assert.deepEqual(crossFileFindings(BOOK, [{ name: "b.facs.xml", text: FACS }]), []);
  // A colour is no pointer, and a line ending in CR alone counts as one.
  const styled = '<facsimile xmlns="http://www.tei-c.org/ns/1.0">\r<zone rend="#ff0000" style="fill: #ff0000"/>\r<zone corresp="#nirgends"/>\r</facsimile>';
  assert.deepEqual(crossFileFindings(BOOK, [{ name: "b.facs.xml", text: styled }]).map((f) => f.message), ["b.facs.xml, Zeile 3: #nirgends in @corresp nennt nichts im Dokument und seinen Begleitdateien. Das hinterlässt auch ein Speichern, das nach dieser Datei und vor dem Dokument abbrach."]);
});

test("saved as new, the companions take names derived from the new document, and its includes name them", () => {
  assert.deepEqual([...derivedNames("b.xml", "neu.xml", ["b.facs.xml", "b-app.xml", "other.xml"])], [["b.facs.xml", "neu.facs.xml"], ["b-app.xml", "neu-app.xml"], ["other.xml", "neu.other.xml"]]);
  const edits = renamedIncludes(BOOK, new Map([["b.facs.xml", "neu&1.facs.xml"]]));
  const out = edits.reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), BOOK);
  assert.equal(out, BOOK.replace('href="b.facs.xml"', 'href="neu&amp;1.facs.xml"'));
  assert.deepEqual(includesOf(out).includes.map((i) => i.href), ["neu&1.facs.xml", "b.app.xml"]);
});

test("a finding in a companion names its file and line, and one in the document keeps its line there", () => {
  const origin = inPlace(BOOK, new Map([["b.facs.xml", FACS]])).origin;
  assert.deepEqual(locate({ message: "m", line: 4, rule: "r" }, origin), { message: "b.facs.xml, Zeile 3: m", line: 0, rule: "r" });
  assert.deepEqual(locate({ message: "m", line: 7 }, origin), { message: "m", line: 4 });
});

test("TC-VAL-07 unresolved @facs pointers in the main document with companions and externalTargets are reported as errors and block acceptance", () => {
  const mainWithMissing = [
    `<TEI xmlns="http://www.tei-c.org/ns/1.0" ${XI}>`,
    "<teiHeader/>",
    '<xi:include href="b.facs.xml"/>',
    '<text><body><pb facs="#page_1"/><p><lb facs="#line_1"/>a<lb facs="#line_missing"/>b</p><pb facs="#page_missing"/></body></text>',
    "</TEI>",
  ].join("\n");
  const facs = '<facsimile xmlns="http://www.tei-c.org/ns/1.0"><surface xml:id="page_1"><zone xml:id="line_1"/></surface></facsimile>';
  const external = (/** @type {string} */ pointer, /** @type {{ element: string }} */ { element }) =>
    (element === "lb" && /^#line_/.test(pointer)) || (element === "pb" && /^#page_/.test(pointer));

  // crossFileFindings checks companion-side pointers (files.slice(1)), leaving main-document @facs/@resp pointers to referenceProblems.
  assert.deepEqual(crossFileFindings(mainWithMissing, [{ name: "b.facs.xml", text: facs }], external), []);

  // referenceProblems with companion pointerTargets catches both unresolved lb/@facs and pb/@facs in the main document as severity "error".
  const targets = pointerTargets(facs);
  const problems = referenceProblems(mainWithMissing, { external, targets });
  assert.deepEqual(
    problems.map((p) => [p.severity, p.line]),
    [
      ["error", 4],
      ["error", 4],
    ],
  );
  assert.match(problems[0].message, /#line_missing/);
  assert.match(problems[1].message, /#page_missing/);

  // As acceptance.js counts them, these errors are faults and keep workingState in "draft" and block acceptance.
  const faults = problems.filter((p) => p.severity === "error").length;
  const blocked = workingState({ wellFormed: true, valid: true, open: 0, faults, status: "", changedSinceAcceptance: false });
  assert.equal(blocked.state, "draft");

  // Once the companion declares both targets with the right kinds, referenceProblems is empty and workingState becomes "ready".
  const completeFacs = '<facsimile xmlns="http://www.tei-c.org/ns/1.0"><surface xml:id="page_1"><zone xml:id="line_1"/><zone xml:id="line_missing"/></surface><surface xml:id="page_missing"/></facsimile>';
  const resolved = referenceProblems(mainWithMissing, { external, targets: pointerTargets(completeFacs) });
  assert.deepEqual(resolved, []);
  const ready = workingState({ wellFormed: true, valid: true, open: 0, status: "", changedSinceAcceptance: false });
  assert.equal(ready.state, "ready");
});

test("TC-NFR-01 what the files say about each other follows every edit of an identifier, a pointer or an include, and an edit of the text reads nothing", () => {
  const book = BOOK.replace("<text>", '<anchor xml:id="a1"/><text>').replace('facs="#p1"/>', 'facs="#p1"/>Der Garten');
  const app = '<standOff xmlns="http://www.tei-c.org/ns/1.0"><note target="#a1"/></standOff>';
  let state = EditorState.create({ doc: book, extensions: [companionsExtension(() => {})] });
  state = state.update(loadCompanions([companionOf({ name: "b.facs.xml", role: "", text: FACS }), companionOf({ name: "b.app.xml", role: "", text: app })])).state;
  let read = 0;
  const texts = () => ({ doc: state.doc, files: companionsOf(state) });
  const cross = createCrossFiles({ onRead: () => read++ });
  const fresh = () => crossFileFindings(state.doc.toString(), companionsOf(state).map((c) => ({ name: c.name, text: companionText(c) })));
  const edit = (/** @type {string} */ was, /** @type {string} */ is) => {
    const from = state.doc.toString().indexOf(was);
    assert.ok(from >= 0, was);
    const before = state.doc;
    const tr = state.update({ changes: { from, to: from + was.length, insert: is } });
    state = tr.state;
    cross.onChange(tr.changes, before, state.doc);
  };
  assert.deepEqual(cross.findings(texts()), []);
  edit("Garten", "Gärten");
  assert.deepEqual(cross.findings(texts()), []);
  assert.equal(read, 1);
  for (const [was, is, found] of /** @type {[string, string, number][]} */ ([
    ['xml:id="a1"', 'xml:id="a2"', 1],
    ['"a2"', '"a1"', 0],
    ['xml:id="a1"', 'xml:id="p1"', 2],
    ['xml:id="p1"', 'xml:id="a1"', 0],
    ["<text>", '<xi:include href="b.app.xml"/><text>', 1],
  ])) {
    edit(was, is);
    assert.equal(cross.findings(texts()).length, found, is);
    assert.deepEqual(cross.findings(texts()), fresh());
  }
  // A document that comes to name a file that is not loaded says nothing until it is.
  edit('href="b.app.xml"/><text>', 'href="b.neu.xml"/><text>');
  assert.equal(cross.companions(texts()), null);
  assert.deepEqual(cross.findings(texts()), []);
  // An edit of a companion gives a new list of them, which is read again.
  edit('<xi:include href="b.neu.xml"/><text>', "<text>");
  const [, second] = companionsOf(state);
  const from = app.indexOf("#a1") + 1;
  state = state.update({ effects: companionEdit(second, [{ from, to: from + 2, insert: "a3" }]) }).state;
  assert.equal(cross.findings(texts()).length, 1);
  assert.deepEqual(cross.findings(texts()), fresh());
});
