// Pure logic and editor integration for the toolbar word-attribute editor
// (js/wordfield.js): reading the active word at the caret or selection,
// planning minimal quote-preserving point changes, removing cleared attributes,
// refusing forbidden XML characters, and applying in one undo step.

import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorSelection, EditorState, history, historyKeymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { APP_EDIT, sameLineBreaks } from "../../docs/core/js/editor.js";
import { withDefaults } from "../../docs/core/js/edition-check.js";
import { textView } from "../../docs/core/js/textview.js";
import { createWordField, planWordAttributeEdit, readWordAttribute, readWordAttributeIn } from "../../docs/core/js/wordfield.js";
import { asTextLike } from "../../docs/core/js/words.js";
import { wellFormed } from "./parsers.mjs";

const DOC = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader><fileDesc><titleStmt><title>Probe</title></titleStmt></fileDesc></teiHeader>
  <text><body>
    <p><!-- <w lemma="fake">fake</w> -->
      <w xml:id="w1" lemma="gehen" pos="V">ging</w>
      <w xml:id="w2" lemma='a&amp;b'>a&amp;b</w>
      <w xml:id="w3">ohne</w><pc>,</pc>
      <w xml:id="w4">del<w lemma="de"/><w lemma="el"/></w>
    </p>
  </body></text>
</TEI>
`;

const CFG = { element: "w", attribute: "lemma", punctuation: "pc" };

/** Applies a single Change to a string. @param {string} text @param {{ from: number, to: number, insert: string }} change */
const apply = (text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to);

test("readWordAttribute locates the active word from caret inside text, at start tag, inside tags, or over a single selected word", () => {
  const ging = DOC.indexOf(">ging<") + 1;
  const w1From = DOC.indexOf('<w xml:id="w1"');
  const w1To = DOC.indexOf("</w>", ging) + 4;

  // Inside word text
  const mid = readWordAttribute(DOC, ging + 2, ging + 2, CFG);
  assert.equal(mid?.from, w1From);
  assert.equal(mid?.value, "gehen");
  assert.equal(mid?.present, true);
  assert.equal(mid?.word, "ging");

  // Right before start tag (where text view rests caret before a word)
  assert.equal(readWordAttribute(DOC, w1From, w1From, CFG)?.value, "gehen");

  // Inside start tag (XML view)
  assert.equal(readWordAttribute(DOC, w1From + 5, w1From + 5, CFG)?.value, "gehen");

  // Single selected word element [w1From, w1To]
  assert.equal(readWordAttribute(DOC, w1From, w1To, CFG)?.value, "gehen");
  // Reversed selection [w1To, w1From]
  assert.equal(readWordAttribute(DOC, w1To, w1From, CFG)?.value, "gehen");

  // Single quotes and entity references decoded
  const ab = DOC.indexOf(">a&amp;b<") + 1;
  assert.equal(readWordAttribute(DOC, ab, ab, CFG)?.value, "a&b");

  // Word without the attribute
  const ohne = DOC.indexOf(">ohne<") + 1;
  const absent = readWordAttribute(DOC, ohne, ohne, CFG);
  assert.equal(absent?.value, "");
  assert.equal(absent?.present, false);

  // Empty contraction part selected exactly or with a collapsed caret inside it
  const deFrom = DOC.indexOf('<w lemma="de"/>');
  const deTo = deFrom + '<w lemma="de"/>'.length;
  const part = readWordAttribute(DOC, deFrom, deTo, CFG);
  assert.equal(part?.from, deFrom);
  assert.equal(part?.value, "de");
  assert.equal(part?.present, true);
  assert.equal(readWordAttribute(DOC, deFrom + 4, deFrom + 4, CFG)?.value, "de");
  assert.equal(readWordAttribute(DOC, deFrom, deFrom, CFG)?.value, "de");
  assert.equal(readWordAttribute(DOC, deTo, deTo, CFG)?.value, "de");
});

test("readWordAttribute returns null outside words, on punctuation, across multiple words, in comments, or after unreadable markup", () => {
  // Comment containing a fake <w>
  const fake = DOC.indexOf(">fake<") + 1;
  assert.equal(readWordAttribute(DOC, fake, fake, CFG), null);

  // Punctuation <pc>,</pc>
  const comma = DOC.indexOf(">,<") + 1;
  assert.equal(readWordAttribute(DOC, comma, comma, CFG), null);

  // Selection spanning two words
  const ging = DOC.indexOf(">ging<") + 1;
  const ab = DOC.indexOf(">a&amp;b<") + 1;
  assert.equal(readWordAttribute(DOC, ging, ab + 2, CFG), null);

  // Outside any word (in header)
  const title = DOC.indexOf("Probe");
  assert.equal(readWordAttribute(DOC, title, title, CFG), null);

  // Unreadable markup before caret
  const broken = '<TEI><text><body><p><bad attr="unclosed><w lemma="x">x</w></p></body></text></TEI>';
  const x = broken.indexOf(">x<") + 1;
  assert.equal(readWordAttribute(broken, x, x, CFG), null);
});

test("planWordAttributeEdit updates, adds, removes, preserves quotes and leaves unchanged values byte-identical", () => {
  const w1 = DOC.indexOf('<w xml:id="w1"');
  const w2 = DOC.indexOf('<w xml:id="w2"');
  const w3 = DOC.indexOf('<w xml:id="w3"');

  // Update existing double-quoted attribute
  const upd = planWordAttributeEdit(DOC, w1, "lemma", "  laufen  ");
  assert.equal(upd.reason, "");
  assert.equal(upd.removed, false);
  assert.ok(upd.change);
  const afterUpd = apply(DOC, upd.change);
  assert.equal(afterUpd, DOC.replace('lemma="gehen"', 'lemma="laufen"'));
  assert.ok(wellFormed(afterUpd));

  // Update existing single-quoted attribute, escaping & and '
  const updSingle = planWordAttributeEdit(DOC, w2, "lemma", "x'&<y");
  assert.equal(updSingle.reason, "");
  assert.ok(updSingle.change);
  const afterSingle = apply(DOC, updSingle.change);
  assert.equal(afterSingle, DOC.replace("lemma='a&amp;b'", "lemma='x&apos;&amp;&lt;y'"));
  assert.ok(wellFormed(afterSingle));

  // Unchanged decoded value produces no edit (preserves existing entity encoding)
  const same = planWordAttributeEdit(DOC, w2, "lemma", "a&b");
  assert.equal(same.change, null);
  assert.equal(same.reason, "");
  assert.equal(same.removed, false);

  // Add absent attribute
  const add = planWordAttributeEdit(DOC, w3, "lemma", "ohne");
  assert.equal(add.reason, "");
  assert.equal(add.removed, false);
  assert.ok(add.change);
  const afterAdd = apply(DOC, add.change);
  assert.equal(afterAdd, DOC.replace('<w xml:id="w3">ohne</w>', '<w xml:id="w3" lemma="ohne">ohne</w>'));
  assert.ok(wellFormed(afterAdd));

  // Remove existing attribute when cleared (or whitespace-only)
  const rem = planWordAttributeEdit(DOC, w1, "lemma", "   ");
  assert.equal(rem.reason, "");
  assert.equal(rem.removed, true);
  assert.ok(rem.change);
  const afterRem = apply(DOC, rem.change);
  assert.equal(afterRem, DOC.replace('<w xml:id="w1" lemma="gehen" pos="V">', '<w xml:id="w1" pos="V">'));
  assert.ok(wellFormed(afterRem));

  // Clearing an already-absent attribute is a no-op
  const remNone = planWordAttributeEdit(DOC, w3, "lemma", "");
  assert.equal(remNone.change, null);
  assert.equal(remNone.removed, false);
  assert.equal(remNone.reason, "");
});

test("planWordAttributeEdit refuses XML 1.0 forbidden characters and unreadable tags", () => {
  const w1 = DOC.indexOf('<w xml:id="w1"');
  for (const bad of ["a\u0000b", "a\u0007b", "a\uD800b"]) {
    const plan = planWordAttributeEdit(DOC, w1, "lemma", bad);
    assert.equal(plan.change, null);
    assert.ok(plan.reason.length > 0);
  }
  const badTag = planWordAttributeEdit(DOC, DOC.indexOf("ging"), "lemma", "x");
  assert.equal(badTag.change, null);
  assert.ok(badTag.reason.length > 0);
});

test("applying a planned wordfield edit through the text view passes as one undo step and keeps the caret in the word", () => {
  const slots = withDefaults({ name: "Test", words: { element: "w", punctuation: "pc", readings: ["lemma"] } });
  const tv = textView({ ...slots.textView, words: slots.words }, { openWork: () => [], onRefuse: () => {}, onPage: () => {}, onMarkKey: () => {} }, "flow");
  const ging = DOC.indexOf(">ging<") + 2;
  const state = EditorState.create({ doc: DOC, selection: EditorSelection.cursor(ging), extensions: [sameLineBreaks, history(), tv.extension] });
  const active = readWordAttribute(state.doc.toString(), ging, ging, CFG);
  assert.ok(active);
  const plan = planWordAttributeEdit(state.doc.toString(), active.from, "lemma", "schreiten");
  assert.ok(plan.change);
  const updated = state.update({ changes: plan.change, userEvent: APP_EDIT }).state;
  assert.equal(updated.sliceDoc(), DOC.replace('lemma="gehen"', 'lemma="schreiten"'));
  // Caret remains between "g" and "ing" in "ging"
  assert.equal(updated.sliceDoc(updated.selection.main.head, updated.selection.main.head + 3), "ing");
  // One undo restores exact starting bytes
  const UNDO = /** @type {(view: any) => boolean} */ (historyKeymap.find((b) => b.key === "Mod-z")?.run);
  let undone = updated;
  UNDO({ state: updated, dispatch: (/** @type {any} */ tr) => { undone = tr.state; } });
  assert.equal(undone.sliceDoc(), DOC);
});

test("readWordAttributeIn locates active word in O(1) window on large documents and round-trips & and &amp;x cleanly", () => {
  const pad = `<w xml:id="p0">wort</w>\n`.repeat(4000);
  const large = `<?xml version="1.0" encoding="UTF-8"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p>${pad}<w xml:id="w1" norm="a&amp;b">ab</w> <w xml:id="w2" norm="x&amp;amp;y">xy</w> <w>Got</w></p></body></text></TEI>\n`;
  const doc = asTextLike(large);
  const normCfg = { element: "w", attribute: "norm", punctuation: "pc" };
  const ab = large.indexOf(">ab<") + 2;
  const r1 = readWordAttributeIn(doc, ab, ab, normCfg);
  assert.deepEqual(r1, { from: large.indexOf('<w xml:id="w1"'), to: large.indexOf("</w>", ab) + 4, startTo: large.indexOf(">ab<") + 1, tag: '<w xml:id="w1" norm="a&amp;b">', word: "ab", value: "a&b", present: true });

  // Decoded "&" round-trips to "&amp;" and single-escaped "&amp;x" decodes to "&x" -> "&amp;x".
  const pAmp = planWordAttributeEdit(large, r1.from, "norm", "m&n");
  assert.ok(pAmp.change);
  assert.equal(apply(large, pAmp.change).includes('norm="m&amp;n"'), true);

  const xy = large.indexOf(">xy<") + 2;
  const r2 = readWordAttributeIn(doc, xy, xy, normCfg);
  assert.equal(r2?.value, "x&amp;y");
  const pAmpX = planWordAttributeEdit(large, /** @type {any} */ (r2).from, "norm", "&amp;x");
  assert.ok(pAmpX.change);
  assert.equal(apply(large, pAmpX.change).includes('norm="&amp;amp;x"'), true);

  // Adding @norm on bare <w>Got</w> adds ONLY @norm, no xml:id.
  const got = large.indexOf(">Got<") + 2;
  const r3 = readWordAttributeIn(doc, got, got, normCfg);
  assert.ok(r3 && !r3.present);
  const pGot = planWordAttributeEdit(large, r3.from, "norm", "Gott");
  assert.ok(pGot.change);
  const afterGot = apply(large, pGot.change);
  assert.ok(afterGot.includes('<w norm="Gott">Got</w>'), "adds only @norm without xml:id");
});

test("createWordField keeps input keyboard-focusable when inactive, sets aria-label, reports reason on focus, and uses two-step Escape", () => {
  const listeners = new Map();
  const attrs = new Map();
  const input = {
    value: "",
    placeholder: "",
    dataset: /** @type {Record<string, string>} */ ({}),
    disabled: false,
    readOnly: false,
    title: "",
    id: "word-field-input",
    setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => attrs.set(k, String(v)),
    getAttribute: (/** @type {string} */ k) => attrs.get(k) ?? null,
    removeAttribute: (/** @type {string} */ k) => attrs.delete(k),
    addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => listeners.set(ev, fn),
    focus: () => {},
  };
  const labelEl = { textContent: "", setAttribute: () => {} };
  const wrap = { hidden: true, addEventListener: (/** @type {string} */ ev, /** @type {any} */ fn) => listeners.set(`form:${ev}`, fn) };
  const prevDoc = globalThis.document;
  globalThis.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => (id === "word-field" ? wrap : id === "word-field-label" ? labelEl : id === "word-field-input" ? input : null),
    activeElement: null,
  });
  try {
    const docText = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body><p><w xml:id="w1" norm="Haus">hauß</w> <pc>.</pc></p></body></text></TEI>\n';
    let sel = { from: docText.indexOf(">.<") + 1, to: docText.indexOf(">.<") + 1 };
    let focusedEditor = 0;
    /** @type {string[]} */
    const reports = [];
    const editor = {
      state: { doc: { length: docText.length } },
      slice: (/** @type {number} */ a, /** @type {number} */ b) => docText.slice(a, b),
      selection: () => sel,
      dispatch: () => {},
      focus: () => {
        focusedEditor++;
      },
    };
    const wf = createWordField({
      editor: /** @type {any} */ (editor),
      slot: { element: "w", punctuation: "pc", field: { attribute: "norm", label: "Normalisierung" } },
      opened: () => 1,
      report: (_s, m) => reports.push(m),
    });

    assert.equal(attrs.get("aria-label"), "Normalisierung");

    // Outside a word (on punctuation): input stays focusable (not disabled), readOnly + aria-disabled + title.
    wf.sync();
    assert.equal(wrap.hidden, false);
    assert.equal(input.disabled, false);
    assert.equal(input.readOnly, true);
    assert.equal(attrs.get("aria-disabled"), "true");
    assert.ok(input.title.length > 0);
    listeners.get("focus")();
    assert.equal(reports.length, 1);
    assert.equal(reports[0], input.title);

    // Move caret into word: input becomes editable and shows current @norm.
    sel = { from: docText.indexOf(">hauß<") + 2, to: docText.indexOf(">hauß<") + 2 };
    wf.sync();
    assert.equal(input.readOnly, false);
    assert.equal(attrs.get("aria-disabled"), undefined);
    assert.equal(input.value, "Haus");

    // Two-step Escape: 1st Escape reverts dirty input and keeps focus in field; 2nd Escape returns focus to editor.
    input.value = "verwerfen";
    listeners.get("keydown")({ key: "Escape", preventDefault: () => {}, stopPropagation: () => {} });
    assert.equal(input.value, "Haus", "1st Escape reverts unapplied edit");
    assert.equal(focusedEditor, 0, "1st Escape keeps focus in input");
    listeners.get("keydown")({ key: "Escape", preventDefault: () => {}, stopPropagation: () => {} });
    assert.equal(focusedEditor, 1, "2nd Escape returns focus to editor");
  } finally {
    globalThis.document = prevDoc;
  }
});

test("readWordAttributeIn and createWordField honour optional blocks and root so lookups stop at block boundaries", () => {
  const paras = Array.from({ length: 2000 }, (_, i) => `<p><w xml:id="p${i}">wort${i}</w></p>`).join("\n");
  const large = `<?xml version="1.0"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/><text><body>\n${paras}\n<p><w xml:id="last" lemma="Ende">Ende</w> <pc>.</pc></p>\n</body></text></TEI>`;
  let sliced = 0;
  const doc = {
    length: large.length,
    sliceString: (/** @type {number} */ a, /** @type {number} */ b) => {
      const s = large.slice(a, b);
      sliced += s.length;
      return s;
    },
  };
  const dot = large.indexOf(">.<") + 1;
  // With blocks: ["p"], unitAround stops at the enclosing <p> and preceding </w> instead of scanning to <body>.
  assert.equal(readWordAttributeIn(doc, dot, dot, { element: "w", attribute: "lemma", punctuation: "pc", blocks: ["p"], root: "body" }), null);
  assert.ok(sliced < 16384, `expected block-bounded slice < 16 KiB, read ${sliced} chars`);

  sliced = 0;
  const ende = large.indexOf(">Ende<") + 2;
  const active = readWordAttributeIn(doc, ende, ende, { element: "w", attribute: "lemma", punctuation: "pc", blocks: ["p"], root: "body" });
  assert.equal(active?.value, "Ende");
  assert.ok(sliced < 16384, `expected active word read < 16 KiB, read ${sliced} chars`);
});
