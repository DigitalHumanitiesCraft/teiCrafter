// The copy of the open document the check worker keeps (js/docsync.js): the
// comments are read in it by the edits since the last time, whatever happened
// between two readings, and speak of the text the editor holds. The real
// worker module answers through the real client. Two faults of the record of
// edits never show through the comments, so it is asked for itself as well.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readComments } from "../../docs/core/js/comments.js";
import { createCommentReader, createDocSync } from "../../docs/core/js/docsync.js";
import { createWorkerClient } from "../../docs/core/js/lib/worker-client.js";
import { EditorState, history, redo, Text, undo } from "../../docs/core/vendor/codemirror/codemirror.js";

const SLOT = { in: "standOff", container: "listApp", entry: "app", from: "from", to: "to", anchor: "anchor", ids: { start: "start_{key}", end: "end_{key}" }, texts: [{ label: "Deutsch", element: "note", attribute: "xml:lang", value: "de" }] };
/** A document with a comment on a word. @param {string} word @param {string} [lead] */
const doc = (word, lead = "Im ") => `<TEI><p>${lead}<anchor xml:id="start_a"/>${word}<anchor xml:id="end_a"/> steht ein Baum.</p></TEI>`;
/** The file of the comments. @param {string} text */
const file = (text) => `<standOff><listApp><app from="#start_a" to="#end_a" type="x"><note xml:lang="de">${text}</note></app></listApp></standOff>`;

let modules = 0;
/** A comment reader over a document in an editor state, with workers that can be ended. @param {string} text @param {string} entries */
function open(text, entries) {
  /** @type {string[]} */
  const sent = [];
  /** @type {((e: any) => void) | null} */
  let crash = null;
  let answers = true;
  const client = createWorkerClient(() => {
    // Each worker has the state of a module of its own.
    const loaded = import(`../../docs/core/js/check-worker.js?worker=${++modules}`);
    /** @type {Record<string, (e: any) => void>} */
    const on = {};
    crash = (e) => on.error(e);
    let queue = Promise.resolve();
    return /** @type {any} */ ({
      addEventListener: (/** @type {string} */ kind, /** @type {any} */ f) => (on[kind] = f),
      terminate() {},
      postMessage(/** @type {any} */ data) {
        sent.push(data.kind);
        queue = queue.then(async () => {
          const { handleRequest } = await loaded;
          if (!answers) on.message({ data: { id: data.id, error: "no answer" } });
          else on.message({ data: { id: data.id, value: await handleRequest(data) } });
        });
      },
    });
  });
  let state = EditorState.create({ doc: text, extensions: [history({ newGroupDelay: 0 })] });
  let kept = Text.of([entries]);
  const reader = createCommentReader({
    ask: async (message, key = "") => {
      const answer = await client.request(message, { limit: 20000, key });
      return answer.ok ? answer.value : null;
    },
    where: () => ({ entries: kept, missing: "" }),
    request: () => ({ slot: SLOT, notes: [], words: null }),
  });
  const take = (/** @type {any} */ tr) => {
    state = tr.state;
    reader.edit(tr.changes);
  };
  reader.opened(state);
  return {
    sent,
    reader,
    lose: () => crash?.({ message: "lost" }),
    answer: (/** @type {boolean} */ does) => (answers = does),
    text: () => state.doc.toString(),
    /** Writes a text before a word. @param {string} word @param {string} insert */
    write: (word, insert) => take(state.update({ changes: { from: state.doc.toString().indexOf(word), insert } })),
    step: (/** @type {typeof undo} */ command) => command({ state, dispatch: take }),
    /** Another document with its file in the same editor. @param {string} next @param {string} nextEntries */
    change(next, nextEntries) {
      state = EditorState.create({ doc: next, extensions: [history({ newGroupDelay: 0 })] });
      kept = Text.of([nextEntries]);
      return reader.opened(state);
    },
    read: () => reader.read(state),
    /** The comments as a reading of a text from the start gives them. @param {string} [of] */
    fresh: (of = state.doc.toString()) => readComments({ slot: SLOT, text: of, entries: kept.toString(), words: null, notes: [] }),
  };
}

test("TC-EDT-25 the comments follow several edits before one reading, undo and redo, handed on as edits", async () => {
  const m = open(doc("Garten"), file("Beet"));
  assert.deepEqual((await m.read())?.answer, m.fresh());
  m.sent.length = 0;
  m.write("Garten", "alten ");
  m.write("Im", "Dort ");
  assert.deepEqual((await m.read())?.answer, m.fresh());
  assert.equal(m.fresh().items[0].words, "alten Garten");
  for (const command of [undo, undo, redo]) {
    m.step(command);
    assert.deepEqual((await m.read())?.answer, m.fresh());
  }
  assert.deepEqual([...new Set(m.sent)], ["edit", "comments"], "neither the document nor the file is sent again");
});

test("TC-EDT-25 the first reading speaks of the text as it was opened, and the edits made before it reach the next one", async () => {
  const m = open(doc("Garten"), file("Beet"));
  const opened = m.text();
  m.write("Garten", "alten ");
  m.write("Im", "Dort ");
  const first = await m.read();
  assert.deepEqual(first?.answer, m.fresh(opened));
  assert.equal(first?.behind, true);
  assert.equal(first?.changes.mapPos(first.answer.items[0].from), m.fresh().items[0].from);
  m.write("steht", "dort ");
  const next = await m.read();
  assert.deepEqual(next?.answer, m.fresh());
  assert.equal(next?.behind, false);
});

test("TC-EDT-25 edits while a reading runs are handed back with its answer", async () => {
  const m = open(doc("Garten"), file("Beet"));
  await m.read();
  const running = m.read();
  m.write("Im", "Dort ");
  m.write("Dort", "Und ");
  const done = await running;
  assert.equal(done?.changes.mapPos(done.answer.items[0].from), m.fresh().items[0].from);
  assert.deepEqual((await m.read())?.answer, m.fresh());
});

test("TC-EDT-25 another document is read whole with its own file, edited before its first reading or not, and a reading of the one before counts for nothing", async () => {
  const m = open(doc("Garten"), file("Beet"));
  await m.read();
  m.write("Garten", "alten ");
  const before = m.read();
  const waits = m.change(doc("Mauer", "An der langen "), file("Stein"));
  assert.equal(await before, null);
  assert.equal(waits(), true);
  assert.deepEqual((await m.read())?.answer, m.fresh());
  assert.equal(waits(), false);
  m.change(doc("Teich", ""), file("Wasser"));
  assert.equal(waits(), false);
  const opened = m.text();
  m.write("Teich", "tiefer ");
  assert.deepEqual((await m.read())?.answer, m.fresh(opened));
  assert.deepEqual((await m.read())?.answer, m.fresh());
});

test("TC-EDT-25 edits of the document before that no reading took are gone when another one opens", async () => {
  const m = open(doc("Garten"), file("Beet"));
  await m.read();
  m.write("Garten", "alten ");
  m.change(doc("Mauer", "An der langen "), file("Stein"));
  const opened = m.text();
  m.write("Mauer", "hohen ");
  m.write("An", "Dort ");
  const first = await m.read();
  assert.deepEqual(first?.answer, m.fresh(opened));
  assert.equal(first?.changes.mapPos(first.answer.items[0].from), m.fresh().items[0].from);
  assert.deepEqual((await m.read())?.answer, m.fresh());
});

test("TC-EDT-25 a lost worker gets the document and the file of the comments again", async () => {
  const m = open(doc("Garten"), file("Beet"));
  await m.read();
  m.lose();
  assert.deepEqual((await m.read())?.answer, m.fresh());
  m.write("Garten", "alten ");
  m.lose();
  assert.deepEqual((await m.read())?.answer, m.fresh());
  const running = m.read();
  m.write("Im", "Dort ");
  m.lose();
  const done = await running;
  assert.equal(done?.changes.mapPos(done.answer.items[0].from), m.fresh().items[0].from);
  m.write("steht", "dort ");
  assert.deepEqual((await m.read())?.answer, m.fresh());
});

test("TC-EDT-25 a first reading that failed is tried again on the opened text, with the edits made since", async () => {
  const m = open(doc("Garten"), file("Beet"));
  const opened = m.text();
  m.answer(false);
  assert.equal((await m.read())?.answer, null);
  m.write("Garten", "alten ");
  assert.equal((await m.read())?.answer, null);
  m.write("Im", "Dort ");
  m.answer(true);
  const done = await m.read();
  assert.deepEqual(done?.answer, m.fresh(opened));
  assert.equal(done?.behind, true);
  assert.equal(done?.changes.mapPos(done.answer.items[0].from), m.fresh().items[0].from);
  assert.deepEqual((await m.read())?.answer, m.fresh());
});

test("the record of edits holds those since the copy was last sent something, and none from before the text was sent", () => {
  const sync = createDocSync();
  let state = EditorState.create({ doc: "abc" });
  const type = (/** @type {string} */ insert) => {
    const tr = state.update({ changes: { from: state.doc.length, insert } });
    state = tr.state;
    sync.edit(tr.changes);
  };
  type("d");
  assert.equal(sync.takeEdit().changes, null);
  const version = sync.takeOpen();
  type("e");
  type("f");
  assert.deepEqual(sync.takeEdit(), { fromVersion: version, version: version + 2, changes: [[4, 4, "ef"]] });
  type("g");
  sync.takeOpen();
  assert.equal(sync.takeEdit().changes, null);
  type("h");
  assert.deepEqual(sync.takeEdit().changes, [[7, 7, "h"]]);
  sync.reset();
  assert.equal(sync.synced, false);
});
