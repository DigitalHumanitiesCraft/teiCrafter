// The pure parts of the save path and of wrapping: encoding with its refusal
// of a lone surrogate, the guarded write with reading back and a time limit,
// the check of programmatic edits against a parser that did not plan them,
// and the tags of an action as point changes (TC-SAV-03 to TC-SAV-05,
// TC-SAV-07, TC-FID-03, TC-FID-06). The wiring is checked in test/browser/.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as actions from "../../docs/core/js/actions.js";
import { sameLineBreaks } from "../../docs/core/js/editor.js";
import { encodeXml, guardedWrite, stateOnDisk } from "../../docs/core/js/files.js";
import * as state from "../../docs/core/js/state.js";
import { EditorState } from "../../docs/core/vendor/codemirror/codemirror.js";
import { withDocument } from "./parsers.mjs";

test("a text with a lone surrogate is refused before it is encoded, with its line", () => {
  assert.throws(() => encodeXml("<TEI>\r\n<p>a\uD800b</p></TEI>", false), /Zeile 2 .*U\+D800/);
  assert.throws(() => encodeXml("<TEI>\n\n<p>\uDFFF</p></TEI>", true), /Zeile 3 .*U\+DFFF/);
  // A pair is one character outside the Basic Multilingual Plane and is written.
  assert.deepEqual(encodeXml("<p>😀</p>", false), new Uint8Array([60, 112, 62, 0xf0, 0x9f, 0x98, 0x80, 60, 47, 112, 62]));
});

const never = () => new Promise(() => {});

/**
 * A file handle on bytes; `tamper` changes what the disk keeps, and the
 * write, the close, the abort or the first read after a close can hang.
 * Each close advances the modification time, and `bump` lets another
 * program write once more right after the read that follows a close.
 */
function handle({ tamper = (/** @type {Uint8Array} */ b) => b, hang = false, hangClose = false, hangAbort = false, hangBack = false, bump = false } = {}) {
  let closed = false;
  const h = {
    bytes: new Uint8Array([1, 2, 3]),
    mtime: 1000,
    log: /** @type {string[]} */ ([]),
    getFile: async () => {
      if (closed && hangBack) await never();
      const file = new File([h.bytes], "a.xml", { lastModified: h.mtime });
      if (closed && bump) h.mtime += 7000;
      closed = false;
      return file;
    },
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (/** @type {Uint8Array} */ data) => {
          if (hang) await never();
          pending = data;
        },
        close: async () => {
          h.bytes = tamper(pending);
          h.mtime += 1000;
          closed = true;
          h.log.push("close");
          if (hangClose) await never();
        },
        abort: async () => {
          h.log.push("abort");
          if (hangAbort) await never();
        },
      };
    },
  };
  return h;
}
const unguarded = { expected: null, stamp: async () => 0, confirm: async () => null };

test("a write counts only when the bytes read back equal the bytes encoded, and then names the time of what it read", async () => {
  const good = handle({ bump: true });
  const bytes = encodeXml("<TEI>ä</TEI>", true);
  const written = await guardedWrite(good, bytes, unguarded);
  assert.equal(written?.handle, good);
  // The time comes from the read-back, not from a later read that may see another program's write.
  assert.equal(written?.modified, 2000);
  assert.deepEqual(good.bytes, bytes);
  const bad = handle({ tamper: (b) => b.slice(0, -1) });
  await assert.rejects(guardedWrite(bad, bytes, unguarded), (err) => /zurückgelesen.*vielleicht geschrieben.*unbekannt/.test(err.message) && err.unconfirmed === true);
});

test("a step of the write that does not end within the time limit ends with a message", { timeout: 5000 }, async () => {
  const h = handle({ hang: true });
  await assert.rejects(guardedWrite(h, encodeXml("<TEI/>", false), { ...unguarded, limit: 50 }), (err) => /nicht innerhalb von/.test(err.message) && !err.unconfirmed);
  assert.deepEqual(h.log, ["abort"]);
  assert.deepEqual(h.bytes, new Uint8Array([1, 2, 3]));
});

test("a close or a read-back that does not end in time is reported as a write that may have happened", { timeout: 5000 }, async () => {
  for (const hanging of [{ hangClose: true }, { hangBack: true }]) {
    const h = handle(hanging);
    await assert.rejects(guardedWrite(h, encodeXml("<TEI/>", false), { ...unguarded, limit: 50 }), (err) => /nicht innerhalb von.*vielleicht geschrieben.*unbekannt/.test(err.message) && err.unconfirmed === true);
  }
});

test("an abort after a write that ran into its limit is not awaited beyond a short limit of its own", { timeout: 10000 }, async () => {
  const h = handle({ hang: true, hangAbort: true });
  const started = Date.now();
  await assert.rejects(guardedWrite(h, encodeXml("<TEI/>", false), { ...unguarded, limit: 2500 }), /Das Schreiben hat nicht innerhalb von 2,5 s/);
  assert.ok(Date.now() - started < 4500, `the abort was awaited for ${Date.now() - started - 2500} ms`);
});

test("a place that does not answer stops the save with its reason, and is not taken for a deleted file", async () => {
  const h = handle();
  const expected = await stateOnDisk(h);
  const fail = (/** @type {string} */ name) => (h.getFile = async () => { throw new DOMException("The program is not running", name); });
  const guard = { expected, stamp: stateOnDisk, confirm: async () => assert.fail("asked to overwrite") };
  fail("NetworkError");
  await assert.rejects(guardedWrite(h, encodeXml("<TEI/>", false), guard), /not running/);
  assert.deepEqual(h.bytes, new Uint8Array([1, 2, 3]));
  fail("NotFoundError");
  assert.ok(Number.isNaN(await stateOnDisk(h)));
});

test("other bytes on disk under an unchanged modification time count as a change and are not overwritten without asking", async () => {
  const h = handle();
  const expected = await stateOnDisk(h);
  // Another program writes and keeps the time, as a copy that keeps timestamps does.
  h.bytes = new Uint8Array([1, 2, 4]);
  let asked = 0;
  const written = await guardedWrite(h, encodeXml("<TEI/>", false), { expected, stamp: stateOnDisk, confirm: async () => (asked++, null) });
  assert.equal(written, null);
  assert.equal(asked, 1);
  assert.deepEqual(h.bytes, new Uint8Array([1, 2, 4]));
  // The unchanged file is written without a question.
  const again = await guardedWrite(h, encodeXml("<TEI/>", false), { expected: await stateOnDisk(h), stamp: stateOnDisk, confirm: async () => (asked++, null) });
  assert.equal(again?.handle, h);
  assert.equal(asked, 1);
});

test("a stream that opens after its limit, or whose second reading of the disk runs out of time, is discarded", { timeout: 5000 }, async () => {
  const late = handle();
  const opened = late.createWritable;
  late.createWritable = async () => {
    await new Promise((r) => setTimeout(r, 150));
    return opened();
  };
  await assert.rejects(guardedWrite(late, encodeXml("<TEI/>", false), { ...unguarded, limit: 50 }), /Öffnen der Datei zum Schreiben/);
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(late.log, ["abort"]);

  const slow = handle();
  let reads = 0;
  const stamp = async () => (++reads > 1 ? never() : 0);
  await assert.rejects(guardedWrite(slow, encodeXml("<TEI/>", false), { expected: 0, stamp, confirm: async () => null, limit: 50 }), /Lesen der Datei/);
  assert.deepEqual(slow.log, ["abort"]);
  assert.deepEqual(slow.bytes, new Uint8Array([1, 2, 3]));
});

/**
 * What a parser that did not plan the edits reads: the identifiers and the
 * stored status, and for a text it refuses what the scanner reads instead,
 * as the editor does.
 * @param {string} text
 */
const facts = (text) => {
  try {
    return withDocument(text, (doc) => {
      /** @type {Map<string, number>} */
      const ids = new Map();
      for (const a of doc.find("//@xml:id")) ids.set(a.value, (ids.get(a.value) ?? 0) + 1);
      const TEI = { t: "http://www.tei-c.org/ns/1.0" };
      const status = doc.get("(//t:teiHeader)[1]/t:revisionDesc", TEI)?.attr("status")?.value ?? "";
      return { wellFormed: true, ids, status };
    });
  } catch {
    return state.scannedFacts(text);
  }
};

test("programmatic edits pass when the parser finds each identifier a record points to exactly once", () => {
  const text = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><respStmt xml:id="editor-E01"/><revisionDesc status="approved"><change who="#editor-E01"/></revisionDesc></teiHeader></TEI>';
  assert.equal(state.writeProblem(facts(text), { wasWellFormed: true, pointers: ["editor-E01"], status: "approved" }), "");
});

test("an identifier written through a character reference is found twice by the parser, so the record fails", () => {
  // libxml2 refuses a second xml:id of the same value outright; the parser of the browser reads the text and counts both.
  const browserReads = { wellFormed: true, ids: new Map([["editor-E01", 2]]), status: "" };
  assert.equal(state.writeProblem(browserReads, { wasWellFormed: true, pointers: ["editor-E01"] }), "die Kennung editor-E01, auf die der Eintrag verweist, steht 2-mal als xml:id im Dokument");
  assert.equal(state.writeProblem(facts("<TEI/>"), { wasWellFormed: true, pointers: ["editor-E01"] }), "die Kennung editor-E01, auf die der Eintrag verweist, steht nicht als xml:id im Dokument");
});

test("an edit that breaks well-formedness, or a status the parser does not read, fails the check", () => {
  assert.equal(state.writeProblem(facts("<TEI><a></TEI>"), { wasWellFormed: true }), "der Text wäre danach nicht mehr wohlgeformt");
  assert.equal(state.writeProblem(facts('<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><revisionDesc status="draft"/></teiHeader></TEI>'), { wasWellFormed: true, status: "approved" }), "revisionDesc/@status lautet danach „draft“ statt „approved“");
});

test("on a text that is not well-formed the scanner reads decoded identifiers and the status, so the withdrawal does not depend on the parser", () => {
  const broken = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><title xml:id="editor&#45;E01"/><respStmt xml:id="editor-E01"/><revisionDesc status="dr&#97;ft"/></teiHeader><p>a < b</p></TEI>';
  const read = state.scannedFacts(broken);
  assert.equal(read.wellFormed, false);
  assert.equal(read.ids.get("editor-E01"), 2);
  assert.equal(read.status, "draft");
  assert.equal(state.writeProblem(read, { wasWellFormed: false, status: "draft" }), "");
});

test("a record that points to an identifier needs the parser, since the scanner counts only up to what it cannot read", () => {
  const single = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><respStmt xml:id="editor-E01"/></teiHeader><p>a < b <seg xml:id="editor-E01"/></p></TEI>';
  assert.equal(state.scannedFacts(single).ids.get("editor-E01"), 1);
  assert.equal(state.writeProblem(state.scannedFacts(single), { wasWellFormed: false, pointers: ["editor-E01"] }), "der Text ist nicht wohlgeformt, daher lässt sich der Verweis nicht prüfen");
});

test("an acceptance written through a character reference is withdrawn as the parser reads it", () => {
  const text = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><revisionDesc status="appr&#111;ved"/></teiHeader></TEI>';
  const { edits } = state.withdrawalEdits(text);
  assert.equal(edits.length, 1);
  const after = text.slice(0, edits[0].from) + edits[0].insert + text.slice(edits[0].to);
  assert.equal(facts(after).status, "draft");
});

const [del] = actions.loadActions({ actions: [{ id: "del", label: "Gestrichen", key: "s", icon: null, element: "del", attributes: [], dialog: "none", lookup: null, views: ["xml"], suggest: null, resolves: { kind: "del", label: "x", marker: "~~([^~\\n<>]+?)~~" }, enabled: true }] });

test("the tags of an action are two point changes, and around a marker they replace only its syntax", () => {
  assert.deepEqual(actions.wrapChanges(10, 20, actions.tags(del)), [
    { from: 10, to: 10, insert: "<del>" },
    { from: 20, to: 20, insert: "</del>" },
  ]);
  assert.deepEqual(actions.keptRange(del, "~~amb~~"), [2, 5]);
  assert.deepEqual(actions.keptRange(del, "Wort"), [0, 4]);
  assert.deepEqual(actions.wrapChanges(10, 17, actions.tags(del), actions.keptRange(del, "~~amb~~")), [
    { from: 10, to: 12, insert: "<del>" },
    { from: 15, to: 17, insert: "</del>" },
  ]);
  assert.equal(actions.wrap(del, "amb", {}), "<del>amb</del>");
  assert.throws(() => actions.tags(del, { rend: "\uFFFE" }), /U\+FFFE/);
});

test("wrapping through the editor's line-break filter keeps a deviating line ending inside the selection", () => {
  const doc = "<p>\n<lb/>mit dem Conte\r\n<lb/>di Savoia\n</p>";
  const from = doc.indexOf("mit");
  const to = doc.indexOf("Savoia") + "Savoia".length;
  const start = EditorState.create({ doc, extensions: [EditorState.lineSeparator.of("\n"), sameLineBreaks] });
  const after = start.update({ changes: actions.wrapChanges(from, to, actions.tags(del)), userEvent: "app.edit" }).state.sliceDoc();
  assert.equal(after, "<p>\n<lb/><del>mit dem Conte\r\n<lb/>di Savoia</del>\n</p>");
});
