// Configurable root/pageBreak caret placement and O(edit) incremental page index (js/tei.js).

import assert from "node:assert/strict";
import { test } from "node:test";
import { caretStart, mapPageStarts, pageAtOffset, pageIndexAt, pageStarts } from "../../docs/core/js/tei.js";
import { createFacsimile } from "../../docs/core/js/facsimile.js";
import { ChangeSet, Text } from "../../docs/core/vendor/codemirror/codemirror.js";

test("caretStart finds first whole-name pageBreak inside root, skips comments/PIs/CDATA, falls back to root content or -1", () => {
  const doc = [
    "<TEI>",
    "  <teiHeader><pb n=\"header\"/></teiHeader>",
    "  <text>",
    "    <front><pb n=\"front\"/></front>",
    "    <!-- <body><pb n=\"commented\"/></body> -->",
    "    <body n=\"a>b\">",
    "      <!-- <pb n=\"in-comment\"/> -->",
    "      <?pi <pb n=\"in-pi\"/> ?>",
    "      <![CDATA[<pb n=\"in-cdata\"/>]]>",
    "      <p xml:id=\"p1\">First</p>",
    "      <pb n=\"1r\"/>",
    "      <p>Second</p>",
    "    </body>",
    "    <back><pb n=\"back\"/></back>",
    "  </text>",
    "</TEI>",
  ].join("\n");

  assert.equal(caretStart(doc), doc.indexOf('<pb n="1r"/>'));
  assert.equal(caretStart(doc, { root: "body", pageBreak: "pb" }), doc.indexOf('<pb n="1r"/>'));
  assert.equal(caretStart(doc, { root: "text", pageBreak: "pb" }), doc.indexOf('<pb n="front"/>'));

  // Whole-name match: pageBreak "p" must not match <pb>, <pc>, <persName>, etc.
  const whole = '<TEI><text><body><pb n="1"/><persName>A</persName><pc>.</pc><p n="first">Text</p></body></text></TEI>';
  assert.equal(caretStart(whole, { root: "body", pageBreak: "p" }), whole.indexOf('<p n="first">'));

  // Without a page break inside root (even if one follows in <back>), returns start of root content.
  const noPbInBody = '<TEI><text><body><p>Hello</p></body><back><pb n="b"/></back></text></TEI>';
  assert.equal(caretStart(noPbInBody, { root: "body", pageBreak: "pb" }), noPbInBody.indexOf("<p>Hello"));

  // Self-closing root returns its start tag offset; absent root returns -1.
  const emptyBody = "<TEI><text><body/></text></TEI>";
  assert.equal(caretStart(emptyBody), emptyBody.indexOf("<body/>"));
  assert.equal(caretStart("<TEI><teiHeader/></TEI>"), -1);
  assert.equal(caretStart(""), -1);

  // Nested root elements stay inside the outer root until its matching closing tag.
  const nested = "<TEI><div n=\"outer\"><div n=\"inner\">text</div><pb n=\"after-inner\"/></div><pb n=\"outside\"/></TEI>";
  assert.equal(caretStart(nested, { root: "div", pageBreak: "pb" }), nested.indexOf('<pb n="after-inner"/>'));
});

test("pageStarts skips comments/CDATA/PIs and matches element names whole; pageIndexAt agrees with pageAtOffset", () => {
  const doc = [
    '<TEI><text><body>',
    '<!-- <p n="comment"/> -->',
    '<![CDATA[<p n="cdata"/>]]>',
    '<?pi <p n="pi"/> ?>',
    '<pb n="1"/><persName>X</persName>',
    '<p n="1">one</p>',
    '<p/>',
    '<p\tn="3">three</p>',
    '</body></text></TEI>',
  ].join("\n");

  const pStarts = pageStarts(doc, "p");
  assert.deepEqual(pStarts, [doc.indexOf('<p n="1">'), doc.indexOf("<p/>"), doc.indexOf('<p\tn="3">')]);

  for (let offset = 0; offset <= doc.length; offset += 7) {
    assert.equal(pageIndexAt(pStarts, offset), pageAtOffset(doc, offset, "p"), `mismatch at offset ${offset}`);
  }
  // Exact boundaries around each page break: an offset at "<" of a page break belongs to that page.
  assert.equal(pageIndexAt(pStarts, pStarts[0] - 1), 0);
  assert.equal(pageIndexAt(pStarts, pStarts[0]), 0);
  assert.equal(pageIndexAt(pStarts, pStarts[1] - 1), 0);
  assert.equal(pageIndexAt(pStarts, pStarts[1]), 1);
  assert.equal(pageIndexAt(pStarts, pStarts[1] + 1), 1);
  assert.equal(pageIndexAt(pStarts, pStarts[2] - 1), 1);
  assert.equal(pageIndexAt(pStarts, pStarts[2]), 2);
  assert.equal(pageIndexAt(pStarts, pStarts[2] + 1), 2);
  for (const s of pStarts) {
    assert.equal(pageAtOffset(doc, s - 1, "p"), pageIndexAt(pStarts, s - 1), `mismatch at ${s - 1}`);
    assert.equal(pageAtOffset(doc, s, "p"), pageIndexAt(pStarts, s), `mismatch at ${s}`);
    assert.equal(pageAtOffset(doc, s + 1, "p"), pageIndexAt(pStarts, s + 1), `mismatch at ${s + 1}`);
  }
});

test("mapPageStarts matches full pageStarts across insertions, deletions, splits and multi-range edits while reading only around the edit", () => {
  const base = Array.from({ length: 200 }, (_, i) => `<pb n="${i}"/><p>Line ${i} text</p>`).join("\n");
  let doc = Text.of(base.split("\n"));
  let starts = pageStarts(base, "pb");

  /** @param {{ from: number, to?: number, insert?: string }[]} specs @param {string} label */
  function step(specs, label) {
    const changes = ChangeSet.of(specs, doc.length);
    doc = changes.apply(doc);
    let sliced = 0;
    const proxy = {
      length: doc.length,
      sliceString(/** @type {number} */ from, /** @type {number} */ to) {
        const s = doc.sliceString(from, to);
        sliced += s.length;
        return s;
      },
    };
    starts = mapPageStarts(starts, changes, proxy, "pb");
    const expected = pageStarts(doc.toString(), "pb");
    assert.deepEqual(starts, expected, label);
    assert.ok(sliced < 512, `${label}: read ${sliced} chars (should be bounded by edit size)`);
  }

  // Plain text edit far from any page break.
  const line50 = doc.toString().indexOf("Line 50");
  step([{ from: line50, to: line50, insert: "inserted " }], "plain insert");

  // Insert a new page break.
  const line100 = doc.toString().indexOf("Line 100");
  step([{ from: line100, to: line100, insert: '<pb n="100b"/>' }], "insert pb");

  // Break an existing <pb into <pbx by inserting 'x' right after '<pb'.
  const pb10 = doc.toString().indexOf('<pb n="10"/>');
  step([{ from: pb10 + 3, to: pb10 + 3, insert: "x" }], "invalidate pb by suffix char");

  // Restore <pbx back to <pb by deleting 'x'.
  step([{ from: pb10 + 3, to: pb10 + 4, insert: "" }], "restore pb by deleting char");

  // Delete a page break whole.
  const pb20 = doc.toString().indexOf('<pb n="20"/>');
  step([{ from: pb20, to: pb20 + '<pb n="20"/>'.length, insert: "" }], "delete pb");

  // Multi-range simultaneous edit.
  const a = doc.toString().indexOf('<pb n="5"/>');
  const b = doc.toString().indexOf("Line 150");
  step(
    [
      { from: a, to: a + 3, insert: "<lb" },
      { from: b, to: b, insert: '<pb n="150b"/>' },
    ],
    "multi-range edit",
  );
});

test("mapPageStarts handles comments, CDATA and PIs: editing inside comments, wrapping <pb/> and uncommenting", () => {
  /** @param {string} initial @param {{ from: number, to?: number, insert?: string }[]} specs @param {string} label */
  function editOnce(initial, specs, label) {
    let doc = Text.of(initial.split("\n"));
    let starts = pageStarts(initial, "pb");
    const changes = ChangeSet.of(specs, doc.length);
    doc = changes.apply(doc);
    starts = mapPageStarts(starts, changes, doc, "pb");
    assert.deepEqual(starts, pageStarts(doc.toString(), "pb"), label);
    return { doc, starts };
  }

  // (a) Editing text inside <!-- <pb/> x --> must never add a phantom <pb/>.
  const commented = '<TEI><text><body><pb n="1"/><!-- <pb/> x --><p>Text</p></body></text></TEI>';
  const xPos = commented.indexOf("x");
  editOnce(commented, [{ from: xPos, to: xPos + 1, insert: "y" }], "edit text inside comment");
  // Editing right after <pb inside a comment (window includes <pb) must not add a phantom <pb/>.
  const pbInComment = commented.indexOf("<pb/>") + 3;
  editOnce(commented, [{ from: pbInComment, to: pbInComment, insert: ' n="ghost"' }], "edit <pb/> tag inside comment");

  // (b) Wrapping an existing <pb/> in <!-- ... --> removes it from starts.
  const live = '<TEI><text><body><pb n="1"/><p>One</p><pb n="2"/><p>Two</p></body></text></TEI>';
  const pb2 = live.indexOf('<pb n="2"/>');
  const pb2End = pb2 + '<pb n="2"/>'.length;
  editOnce(
    live,
    [
      { from: pb2, to: pb2, insert: "<!-- " },
      { from: pb2End, to: pb2End, insert: " -->" },
    ],
    "wrap <pb/> in comment (single multi-range edit)",
  );
  // Two-step wrap: insert <!-- first, then -->.
  {
    let doc = Text.of([live]);
    let starts = pageStarts(live, "pb");
    const c1 = ChangeSet.of([{ from: pb2, to: pb2, insert: "<!-- " }], doc.length);
    doc = c1.apply(doc);
    starts = mapPageStarts(starts, c1, doc, "pb");
    assert.deepEqual(starts, pageStarts(doc.toString(), "pb"), "insert opening <!--");
    const end2 = doc.toString().indexOf('<pb n="2"/>') + '<pb n="2"/>'.length;
    const c2 = ChangeSet.of([{ from: end2, to: end2, insert: " -->" }], doc.length);
    doc = c2.apply(doc);
    starts = mapPageStarts(starts, c2, doc, "pb");
    assert.deepEqual(starts, pageStarts(doc.toString(), "pb"), "insert closing -->");
  }
  // Wrap in CDATA and PI.
  editOnce(
    live,
    [
      { from: pb2, to: pb2, insert: "<![CDATA[" },
      { from: pb2End, to: pb2End, insert: "]]>" },
    ],
    "wrap <pb/> in CDATA",
  );
  editOnce(
    live,
    [
      { from: pb2, to: pb2, insert: "<?pi " },
      { from: pb2End, to: pb2End, insert: " ?>" },
    ],
    "wrap <pb/> in PI",
  );

  // (c) Uncommenting <!-- <pb/> --> restores the page break (all deletion styles).
  const openAt = commented.indexOf("<!--");
  const closeAt = commented.indexOf("-->");
  editOnce(commented, [{ from: openAt, to: openAt + 4, insert: "" }], "uncomment by deleting <!--");
  editOnce(
    commented,
    [
      { from: openAt, to: openAt + 4, insert: "" },
      { from: closeAt, to: closeAt + 3, insert: "" },
    ],
    "uncomment by deleting both <!-- and -->",
  );
  editOnce(commented, [{ from: openAt + 3, to: openAt + 4, insert: "" }], "uncomment by breaking <!-- to <!-");

  // Normal edit in a document that begins with an XML declaration PI stays bounded.
  const withPi = `<?xml version="1.0" encoding="UTF-8"?>\n${Array.from({ length: 100 }, (_, i) => `<pb n="${i}"/><p>Line ${i}</p>`).join("\n")}`;
  let doc = Text.of(withPi.split("\n"));
  let starts = pageStarts(withPi, "pb");
  const at = withPi.indexOf("Line 50");
  const cs = ChangeSet.of([{ from: at, to: at, insert: "extra " }], doc.length);
  doc = cs.apply(doc);
  let sliced = 0;
  const proxy = {
    length: doc.length,
    sliceString(/** @type {number} */ from, /** @type {number} */ to) {
      const s = doc.sliceString(from, to);
      sliced += s.length;
      return s;
    },
  };
  starts = mapPageStarts(starts, cs, proxy, "pb");
  assert.deepEqual(starts, pageStarts(doc.toString(), "pb"), "edit after XML PI");
  assert.ok(sliced < 512, `read ${sliced} chars (should stay bounded by edit size)`);
});

test("createFacsimile skips source reads on prose edits and refreshes on facsimile/pageBreak edits or markDirty", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRO = globalThis.ResizeObserver;
  const byId = new Map();
  const fakeEl = () => {
    const attrs = /** @type {Record<string, string>} */ ({});
    return {
      dataset: /** @type {Record<string, string>} */ ({}),
      textContent: "",
      value: "",
      hidden: false,
      disabled: false,
      className: "",
      addEventListener() {},
      replaceChildren() {},
      setAttribute(/** @type {string} */ k, /** @type {string} */ v) {
        attrs[k] = v;
      },
      getAttribute(/** @type {string} */ k) {
        return attrs[k] ?? null;
      },
      focus() {},
      click() {},
    };
  };
  const get = (/** @type {string} */ id) => {
    if (!byId.has(id)) byId.set(id, fakeEl());
    return byId.get(id);
  };
  /** @type {any} */ (globalThis).document = {
    activeElement: null,
    getElementById: get,
    createElement: () => fakeEl(),
    createElementNS: () => fakeEl(),
  };
  /** @type {any} */ (globalThis).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  /** @type {any} */ (globalThis).window = {
    addEventListener() {},
    OpenSeadragon: () => ({
      addHandler() {},
      open() {},
      close() {},
      removeOverlay() {},
      addOverlay() {},
      viewport: { zoomBy() {}, goHome() {}, setRotation() {}, getRotation: () => 0 },
    }),
  };
  try {
    const xmlText = [
      '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
      '  <facsimile><surface xml:id="s1"><graphic url="https://example.org/p1.jpg"/></surface></facsimile>',
      '  <text><body><pb n="1r" facs="#s1"/><p>Ordinary prose text.</p></body></text>',
      "</TEI>",
    ].join("\n");
    let doc = Text.of(xmlText.split("\n"));
    let sourceReads = 0;
    const facsimile = createFacsimile({
      opened: () => 1,
      manifestFor: () => "",
      imageService: () => null,
      source: () => {
        sourceReads++;
        return { text: doc.toString(), base: "https://example.org/doc.xml" };
      },
      onTurn() {},
      zones: null,
      selected: () => ({ text: "", from: 0, page: 0 }),
      pageText: () => null,
      select() {},
      pageBreak: "pb",
    });

    const facts = { title: "T", idnos: {}, pageCount: 1, status: "" };
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 1, "initial open reads source once");

    // Second showFacsimile without any edit reads nothing.
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 1, "repeated showFacsimile without edit reads nothing");

    // Prose keystroke does not dirty TEI facsimile.
    const proseAt = doc.toString().indexOf("Ordinary");
    const proseChanges = ChangeSet.of([{ from: proseAt, to: proseAt, insert: "Very " }], doc.length);
    const beforeProse = doc;
    doc = proseChanges.apply(doc);
    facsimile.noteChange(proseChanges, beforeProse, doc);
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 1, "prose edit must not trigger source().text read");

    // Editing inside a <pb .../> tag dirties TEI facsimile and triggers a refresh.
    const pbAttrAt = doc.toString().indexOf("1r");
    const pbChanges = ChangeSet.of([{ from: pbAttrAt, to: pbAttrAt + 2, insert: "1v" }], doc.length);
    const beforePb = doc;
    doc = pbChanges.apply(doc);
    facsimile.noteChange(pbChanges, beforePb, doc);
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 2, "edit inside <pb> tag must refresh facsimile");

    // Editing inside a <graphic .../> url attribute dirties TEI facsimile.
    const urlAt = doc.toString().indexOf("p1.jpg");
    const urlChanges = ChangeSet.of([{ from: urlAt, to: urlAt + 6, insert: "p2.jpg" }], doc.length);
    const beforeUrl = doc;
    doc = urlChanges.apply(doc);
    facsimile.noteChange(urlChanges, beforeUrl, doc);
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 3, "edit inside <graphic> tag must refresh facsimile");

    // Explicit markDirty (e.g. companion changed) triggers a refresh.
    facsimile.markDirty();
    facsimile.showFacsimile(facts);
    assert.equal(sourceReads, 4, "markDirty must trigger refresh");
  } finally {
    if (prevDoc === undefined) delete /** @type {any} */ (globalThis).document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete /** @type {any} */ (globalThis).window;
    else globalThis.window = prevWin;
    if (prevRO === undefined) delete /** @type {any} */ (globalThis).ResizeObserver;
    else globalThis.ResizeObserver = prevRO;
  }
});
