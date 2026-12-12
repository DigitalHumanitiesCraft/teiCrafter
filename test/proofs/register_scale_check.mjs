import assert from "node:assert/strict";
import { editionFromDocument, parseEdition } from "../../docs/js/editor/edition.js";
import { resolvedSpanGroups, spanEntityId } from "../../docs/js/editor/span-projection.js";
import { applyMutation, readEntities, updateEntity } from "../../docs/js/editor/standoff.js";
import { parseDocument } from "../../docs/js/editor/tei-document.js";

const tei = (entities, groups, body) =>
  `<TEI xmlns="http://www.tei-c.org/ns/1.0"><standOff><listPerson>${entities}</listPerson>${groups}</standOff>`
  + `<text><body>${body}</body></text></TEI>`;
const person = (id) => `<person xml:id="${id}"><persName>${id}</persName></person>`;
const anchor = (id) => `<anchor xml:id="${id}"/>`;
const span = (from, to, target) => `<span from="#${from}" to="#${to}" ana="${target}" resp="#editor"/>`;
const group = (id, type, spans) => `<spanGrp xml:id="${id}" type="${type}">${spans}</spanGrp>`;
const repeat = (size, create) => Array.from({ length: size }, (_, i) => create(i)).join("");

function assertProjection(state) {
  const expected = new Map(state.cells.map((cell) => [cell, []]));
  for (const { id, type, ranges } of resolvedSpanGroups(state.doc)) {
    if (type !== "entity") continue;
    for (const range of ranges) {
      const ref = spanEntityId(range);
      if (!ref) continue;
      for (const cell of state.cells) {
        if (!cell.gap && cell.end > range.start && cell.start < range.end) {
          expected.get(cell).push({ kind: "mention", localName: "span", ref, el: range.span,
            resp: range.resp, standOff: true, standOffGroupId: id });
        }
      }
    }
  }
  for (const cell of state.cells) {
    const layers = expected.get(cell);
    const actual = cell.layers.filter((layer) => layer.standOff);
    assert.deepEqual(actual, layers, cell.id);
    actual.forEach((layer, i) => assert.equal(layer.el, layers[i].el));
    assert.equal(cell.mention,
      cell.layers.find((layer) => !layer.standOff && layer.kind === "mention")?.ref ?? layers[0]?.ref ?? null,
      cell.id);
  }
}

// Reverse interval order, overlap across groups, exact boundaries, and a
// non-text gap that encloses a text cell in the lenient reader.
const edgeCase = tei(["p1", "p2", "p3"].map(person).join(""),
  group("first", "entity", span("b", "c", "#p2") + span("a", "c", "#p1") + span("c", "d", "#p1"))
  + group("second", "entity", span("a", "b", "#p2") + span("a", "missing", "#p3")
    + span("a", "c", "other.xml#p3") + span("d", "tail", "#p3"))
  + group("topic", "topic", span("a", "d", "#p3")),
  `<p>Before${anchor("a")}Alpha${anchor("b")}<gap><desc>Missing</desc></gap>`
  + `<persName ref="#p3">Beta</persName>${anchor("c")}<![CDATA[Gamma]]>${anchor("d")}After</p>${anchor("tail")}`);
const state = parseEdition(edgeCase);
assertProjection(state);
assert.ok(state.cells.some((cell) => cell.gap));
assert.deepEqual(state.cells.find((cell) => cell.text === "Beta").layers.map((layer) => layer.ref),
  ["p3", "p2", "p1"]);
assert.equal(state.doc.serialize(), edgeCase);
const mutation = applyMutation(state.doc, (doc) => updateEntity(doc, "p2", { name: "Renamed & retained" }));
assert.ok(mutation.changed);
const reopened = parseEdition(mutation.doc.serialize());
assert.equal(reopened.doc.serialize(), edgeCase.replace(">p2<", ">Renamed &amp; retained<"));
assert.equal(readEntities(reopened.doc).persons[1].name, "Renamed & retained");
assertProjection(reopened);
console.log("Stand-off reading projection, register rename and reopening agree with the reference scan.");

function medianMs(run) {
  for (let i = 0; i < 4; i++) run();
  const samples = Array.from({ length: 9 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return samples[4].toFixed(2);
}

// Optional timings avoid machine-dependent assertions. The same fixture and
// runner can be used before and after a production change.
if (process.argv.includes("--measure")) {
  for (const size of [1000, 4000, 8000]) {
    const raw = tei(repeat(size, (i) => person(`p${i}`)),
      group("entities", "entity", repeat(size, (i) => span(`a${i}`, `b${i}`, `#p${i}`))),
      `<p>${repeat(size, (i) => `${anchor(`a${i}`)}<w>Word</w>${anchor(`b${i}`)}`)}</p>`);
    const doc = parseDocument(raw);
    const lastId = `p${size - 1}`;
    const project = () => editionFromDocument(doc);
    const lookup = () => updateEntity(doc, lastId, { name: lastId });
    const projected = project();
    assert.equal(projected.cells.length, size);
    assert.ok(projected.cells.every((cell, i) => cell.mention === `p${i}`));
    assert.equal(lookup(), doc);
    console.log(`${size} cells/spans/entries, median of 9: projection ${medianMs(project)} ms, `
      + `fresh open ${medianMs(() => parseEdition(raw))} ms, register no-op ${medianMs(lookup)} ms`);
  }
}
