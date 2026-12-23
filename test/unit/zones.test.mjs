// TC-FAC-04: the zones of the page shown, read from the surface of that page
// alone and filtered by their type, the zones of the lines a selection
// covers, and the line a zone chosen in the image leads back to.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkEdition, withDefaults } from "../../docs/core/js/edition-check.js";
import { drawingOrder, revealMove, selectionZones, surfaceZones, zoneTargets } from "../../docs/core/js/zones.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../../docs/core/edition.schema.json", import.meta.url), "utf8"));
const FACSIMILE = `<facsimile>
  <surface xml:id="s1" ulx="0" uly="0" lrx="200" lry="300">
    <graphic url="1.jpg"/>
    <!-- <zone xml:id="commented" points="0,0 1,0 1,1"/> -->
    <zone xml:id="z1" type="Line" points="10,10 190,10 190,20 10,20"/>
    <zone xml:id="col" type="Column" ulx="5" uly="5" lrx="100" lry="290">
      <zone xml:id="z2" type="Line" ulx="10" uly="30" lrx="90" lry="40"/>
    </zone>
    <zone xml:id="broken" points="10,10 zwanzig"/>
  </surface>
  <surface xml:id="s2"><graphic url="2.jpg"/><zone xml:id="z3" points="1,1 2,1 2,2"/></surface>
</facsimile>`;
const OPTIONS = { lineBreak: "lb", attribute: "facs" };

test("TC-FAC-04 the zones of one surface are read with its extent, a rectangle as a polygon, and nothing of another surface", () => {
  const zones = surfaceZones(FACSIMILE, "s1");
  assert.deepEqual(zones?.extent, { x: 0, y: 0, width: 200, height: 300 });
  assert.deepEqual([...(zones?.zones ?? new Map())], [
    ["z1", "10,10 190,10 190,20 10,20"],
    ["col", "5,5 100,5 100,290 5,290"],
    ["z2", "10,30 90,30 90,40 10,40"],
  ]);
  const other = surfaceZones(FACSIMILE, "s2");
  assert.equal(other?.extent, null, "a surface without an extent takes the pixels of its image");
  assert.deepEqual([...(other?.zones.keys() ?? [])], ["z3"]);
  assert.equal(surfaceZones(FACSIMILE, "s9"), null);
  assert.deepEqual([...(surfaceZones(FACSIMILE, "s1", ["Line"])?.zones.keys() ?? [])], ["z1", "z2"], "a list of types reads only zones of those types");
  assert.deepEqual([...(surfaceZones(FACSIMILE, "s2", ["Line"])?.zones.keys() ?? [])], [], "a zone without a type is not of a type listed");
  assert.equal(surfaceZones(FACSIMILE.replace('xml:id="s2"', 'xml:id="s1"'), "s1"), null, "an identifier given twice names no surface");
});

test("TC-FAC-04 the caret's line names its zone through the last line break, an element that holds the caret comes first", () => {
  const page = '<pb facs="#s1"/><p><lb facs="#z1"/>erste Zeile <lb facs="#z2"/>zweite <seg facs="#col">in der Spalte</seg> <lb facs="#fremd"/>dritte</p>';
  const has = (/** @type {string} */ id) => ["z1", "z2", "col"].includes(id);
  const caret = (/** @type {number} */ at, /** @type {any} */ options = OPTIONS) => [...selectionZones(page.slice(0, at), at, options, has)];
  const at = (/** @type {string} */ words) => page.indexOf(words) + 2;
  assert.deepEqual(caret(at("erste")), ["z1"]);
  assert.deepEqual(caret(at("zweite")), ["z2"]);
  assert.deepEqual(caret(at("in der")), ["col"]);
  assert.deepEqual(caret(at("dritte")), [], "a broken pointer ends the preceding line");
  for (const gap of ['<lb/>', '<lb facs="#fremd"></lb>']) {
    const text = '<lb facs="#z1"></lb>erste ' + gap + 'zweite';
    assert.deepEqual([...selectionZones(text, text.length, OPTIONS, has)], []);
    assert.deepEqual([...selectionZones(text, text.indexOf("erste"), OPTIONS, has)], ["z1"]);
  }
  assert.deepEqual(caret(5), [], "before the first line no zone is the caret's");
  assert.deepEqual(caret(page.indexOf('facs="#z2"')), ["z1"], "a caret inside a tag belongs to the line before it");
  // Another line element and another attribute are named by the edition.
  assert.deepEqual([...selectionZones('<pb/><l corresp="#z1"/>a', 23, { lineBreak: "l", attribute: "corresp" }, has)], ["z1"]);
  // Pair-form line-break elements (<lb facs="#z1"></lb>) update the active line zone as empty elements do.
  const pair = '<pb facs="#s1"></pb><p><lb facs="#z1"></lb>erste <lb facs="#z2"></lb>zweite</p>';
  assert.deepEqual([...selectionZones(pair.slice(0, pair.indexOf("erste") + 2), pair.indexOf("erste") + 2, OPTIONS, has)], ["z1"]);
  assert.deepEqual([...selectionZones(pair.slice(0, pair.indexOf("zweite") + 2), pair.indexOf("zweite") + 2, OPTIONS, has)], ["z2"]);
});

test("TC-FAC-04 a selection marks the zones of every line it covers, and not of the line that begins where it ends", () => {
  const page = '<pb facs="#s1"/><p><lb facs="#z1"/>erste Zeile <lb facs="#z2"/>zweite <seg facs="#col">x</seg> <lb facs="#z3"/>dritte</p>';
  const has = (/** @type {string} */ id) => ["z1", "z2", "z3", "col"].includes(id);
  const select = (/** @type {string} */ from, /** @type {string} */ to) => [...selectionZones(page.slice(0, page.indexOf(to)), page.indexOf(from), OPTIONS, has)];
  assert.deepEqual(select("erste", "Zeile"), ["z1"]);
  assert.deepEqual(select("Zeile", "x</seg>"), ["z1", "z2", "col"]);
  assert.deepEqual(select("erste", "<lb facs=\"#z3"), ["z1", "z2", "col"], "the line that begins at the end of the selection is not covered");
  assert.deepEqual(select("zweite", "dritte"), ["z2", "col", "z3"]);
});

test("TC-FAC-04 a zone chosen in the image leads to the line of the page that names it, and a zone of several lines to none", () => {
  const page = '<pb facs="#s1"/><p><lb facs="#z1"/>erste <lb facs="#z2 #z4"/>zweite <seg facs="#col">dritte</seg> <lb facs="#z4"/>vierte</p>';
  assert.deepEqual(zoneTargets(page, "z2", OPTIONS), [page.indexOf("zweite")]);
  assert.deepEqual(zoneTargets(page, "z1", OPTIONS), [page.indexOf("erste")]);
  assert.deepEqual(zoneTargets(page, "col", OPTIONS), [page.indexOf("dritte")]);
  assert.deepEqual(zoneTargets(page, "z4", OPTIONS), [page.indexOf("zweite"), page.indexOf("vierte")]);
  assert.deepEqual(zoneTargets(page, "z9", OPTIONS), []);
  const wrapped = '<lb facs="#z1"></lb>\n   <!-- hint --><w>erste</w><lb facs="#z2"/><lb facs="#z3"/>dritte';
  assert.deepEqual(zoneTargets(wrapped, "z1", OPTIONS), [wrapped.indexOf("erste")]);
  assert.deepEqual(zoneTargets(wrapped, "z2", OPTIONS), [wrapped.indexOf('<lb facs="#z3"')]);
});

test("TC-FAC-04 the zones are off unless the edition names them, and the line break of the text view is their default", () => {
  assert.equal(withDefaults({}).facsimileZones, null);
  assert.deepEqual(withDefaults({ facsimileZones: {} }).facsimileZones, { lineBreak: "lb", attribute: "facs", type: null });
  assert.deepEqual(withDefaults({ textView: { lineBreak: "l" }, facsimileZones: { attribute: "corresp" } }).facsimileZones, { lineBreak: "l", attribute: "corresp", type: null });
  const edition = { name: "Probe", storageKey: "probe" };
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { lineBreak: "lb", type: ["Line"] } }, SCHEMA), []);
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { type: "Line" } }, SCHEMA).map((p) => p.slot), ["facsimileZones.type"]);
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { line: "lb" } }, SCHEMA).map((p) => p.slot), ["facsimileZones.line"]);
});

test("TC-FAC-06 a caret behind a column break belongs to the line that follows it, not to the last line of the column before", () => {
  const page = '<pb/><cb/><p><lb facs="#z1"/>erste</p><cb/>\n<p><lb facs="#z2"/>zweite <cb/>ohne Zeile</p>';
  const has = (/** @type {string} */ id) => ["z1", "z2"].includes(id);
  const at = page.indexOf("<cb/>", 12) + 5;
  const zones = (/** @type {number} */ pos, /** @type {any} */ options) => [...selectionZones(page.slice(0, pos), pos, options, has, undefined, page.slice(pos))];
  assert.deepEqual(zones(at, OPTIONS), ["z1"], "without a column break of the edition nothing changes");
  const columns = { ...OPTIONS, columnBreak: "cb" };
  assert.deepEqual(zones(at, columns), ["z2"]);
  assert.deepEqual(zones(page.indexOf("<cb/>") + 5, columns), ["z1"]);
  assert.deepEqual(zones(page.indexOf("zweite") + 2, columns), ["z2"]);
  assert.deepEqual(zones(page.indexOf("ohne"), columns), [], "a column that begins without a line has no zone");
});

const KINDS = [
  { type: "TextRegion", subtype: ["header"], label: "Heads", style: "dashed" },
  { type: "TextRegion", label: "Text", style: "dotted" },
  { type: "ImageRegion", subtype: ["small", "large"], label: "Pictures", style: "dash-dot" },
];
const REGIONS = `<facsimile><surface xml:id="s1" ulx="0" uly="0" lrx="100" lry="100">
  <zone xml:id="r1" type="TextRegion" subtype="header" ulx="0" uly="0" lrx="100" lry="10"/>
  <zone xml:id="r2" type="TextRegion" subtype="paragraph" ulx="0" uly="10" lrx="50" lry="100"><zone xml:id="z1" type="Line" ulx="1" uly="11" lrx="49" lry="20"/></zone>
  <zone type="ImageRegion" subtype="large" points="60,60 90,60 90,90"/>
  <zone xml:id="r4" type="ImageRegion" subtype="unknown" ulx="0" uly="0" lrx="5" lry="5"/>
  <zone xml:id="r5" type="Other" ulx="0" uly="0" lrx="5" lry="5"/>
</surface></facsimile>`;

test("TC-FAC-05 further kinds of zones are read by type and subtype beside the line zones, the first kind that fits, and stay out of the line zones", () => {
  const read = surfaceZones(REGIONS, "s1", ["Line"], KINDS);
  assert.deepEqual([...(read?.zones.keys() ?? [])], ["z1"]);
  assert.deepEqual(read?.regions, [
    { id: "r1", kind: 0, points: "0,0 100,0 100,10 0,10" },
    { id: "r2", kind: 1, points: "0,10 50,10 50,100 0,100" },
    { id: "", kind: 2, points: "60,60 90,60 90,90" },
  ], "each keeps its xml:id, which a zone for viewing may lack, and a subtype or type no kind names is not drawn");
  // Without a list of line types, the zones no kind names are the line zones.
  assert.deepEqual([...(surfaceZones(REGIONS, "s1", null, KINDS)?.zones.keys() ?? [])], ["z1", "r4", "r5"]);
  assert.deepEqual(surfaceZones(REGIONS, "s1", null)?.regions, [], "without kinds every zone is a line zone as before");
});

test("TC-FAC-05 zones are drawn from the largest to the smallest, so that the smallest lies on top wherever it stands in the file", () => {
  const nested = `<facsimile><surface xml:id="s1">
    <zone xml:id="small" type="ImageRegion" subtype="small" points="40,40 40,60 60,60 60,40"/>
    <zone xml:id="large" type="ImageRegion" subtype="large" ulx="10" uly="10" lrx="90" lry="90"/>
    <zone xml:id="line" type="Line" ulx="20" uly="45" lrx="80" lry="50"/>
    <zone xml:id="other" type="Line" ulx="20" uly="70" lrx="80" lry="75"/>
  </surface></facsimile>`;
  const read = surfaceZones(nested, "s1", ["Line"], KINDS);
  assert.ok(read);
  assert.deepEqual(drawingOrder(read).map(({ id, kind }) => [id, kind]), [["large", 2], ["small", 2], ["line", -1], ["other", -1]], "whatever the direction of the points, and zones of one size in the order of the file");
});

test("TC-FAC-05 the edition names each kind with type, label and a known outline style", () => {
  const edition = { name: "Probe", storageKey: "probe" };
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { type: ["Line"], label: "Lines", kinds: KINDS } }, SCHEMA), []);
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { kinds: [{ type: "TextRegion", label: "Text", style: "red" }] } }, SCHEMA).map((p) => p.slot), ["facsimileZones.kinds[0].style"]);
  assert.deepEqual(checkEdition({ ...edition, facsimileZones: { kinds: [{ type: "TextRegion", style: "dashed" }] } }, SCHEMA).map((p) => p.slot), ["facsimileZones.kinds[0].label"]);
});

test("TC-FAC-06 a box outside the view is brought in by the smallest offset, one inside it moves nothing, and only a box larger than the view zooms out", () => {
  const view = { width: 400, height: 300 };
  const box = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ right, /** @type {number} */ bottom) => ({ left, top, right, bottom });
  assert.equal(revealMove(box(10, 10, 390, 40), view, 8), null);
  assert.equal(revealMove(box(0, 0, 400, 300), view, 8), null, "a box that touches the edge is visible");
  assert.deepEqual(revealMove(box(10, 290, 200, 320), view, 8), { scale: 1, dx: 0, dy: 28 });
  assert.deepEqual(revealMove(box(-50, 10, 100, 40), view, 8), { scale: 1, dx: -58, dy: 0 });
  assert.deepEqual(revealMove(box(410, -20, 450, 0), view, 8), { scale: 1, dx: 58, dy: -28 });
  const wide = revealMove(box(0, 100, 768, 120), view, 8);
  assert.equal(wide?.scale, 0.5);
  // Zoomed about the middle of the view, the box runs from 100 to 484 and is moved left until it fits.
  assert.deepEqual(wide, { scale: 0.5, dx: 92, dy: 0 });
});
