// Proposals of an outside producer: reading a proposal file against the
// example letter, the refusals at that trust boundary, the declarations an
// acceptance adds, and how an edit withdraws a proposal.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EditorState } from "../../docs/vendor/codemirror/codemirror.js";
import { loadActions, wrapChanges } from "../../docs/js/actions.js";
import { declarationEdits, dropProposal, proposalField, readProposals, setProposals } from "../../docs/js/proposals.js";
import { source } from "../../docs/js/source.js";

const LETTER = readFileSync(new URL("../../docs/data/o_szd.1222.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const actions = loadActions(JSON.parse(readFileSync(new URL("../../docs/data/actions.json", import.meta.url), "utf8")));
const read = (/** @type {any[]} */ proposals, document = "o_szd.1222") => readProposals({ document, proposals }, LETTER, { documentId: "o_szd.1222", actions });

test("proposals are placed at their offsets, by context or by occurrence", () => {
  const at = LETTER.indexOf("Reichner");
  const { placed, stale } = read([
    { id: "a", text: "Reichner", offset: { from: at, to: at + 8 }, element: "persName", attributes: { ref: "#SZDPER.2188" } },
    { id: "b", text: "New York", context: { before: "Press, ", after: ", 18" }, element: "placeName", attributes: {} },
    { id: "c", text: "Fuchs", offset: { from: 5, to: 10 }, element: "persName" },
    { id: "d", text: "nirgends im Brief", element: "persName" },
  ]);
  assert.deepEqual(placed.map((p) => `${p.id}:${LETTER.slice(p.from, p.to)}`).sort(), ["a:Reichner", "b:New York", "c:Fuchs"]);
  assert.ok(placed.every((p, i) => i === 0 || placed[i - 1].from < p.from), "in document order");
  assert.equal(LETTER.slice(placed.find((p) => p.id === "b").from - 7, placed.find((p) => p.id === "b").from), "Press, ");
  assert.deepEqual(stale.map((s) => s.id), ["d"]);
});

test("a name across a line break is placed, a passage across other markup is not", () => {
  const broken = LETTER.slice(LETTER.indexOf("H~~amb~~"), LETTER.indexOf("Goetzfried") + "Goetzfried".length);
  const { placed, stale } = read([
    { id: "lb", text: broken, element: "persName" },
    { id: "p", text: "Meingast!\n      </p>", element: "persName" },
    { id: "header", text: "Anna Meingast", element: "persName" },
  ]);
  assert.deepEqual(placed.map((p) => p.id), ["lb"]);
  assert.deepEqual(stale.map((s) => s.id).sort(), ["header", "p"]);
});

test("a proposal file may not claim a review, and must belong to the document", () => {
  const { placed, refused } = read([
    { id: "1", text: "Fuchs", element: "persName", status: "accepted" },
    { id: "2", text: "Fuchs", element: "persName", attributes: { resp: "#resp-editor-review" } },
    { id: "3", text: "Fuchs", element: "persName", reviewer: "x" },
    { id: "4", text: "Fuchs", element: "script" },
    { id: "5", text: "Fuchs", element: "persName", attributes: { onclick: "x" } },
    { id: "6", text: "Fuchs", element: "persName", status: "proposed-open" },
  ]);
  assert.deepEqual(refused.map((r) => r.id), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(placed.map((p) => p.id), ["6"]);
  assert.throws(() => read([], "o_szd.1750"), /gehören zu o_szd.1750/);
  assert.throws(() => readProposals({}, LETTER, { documentId: "", actions }), /keine Vorschlagsdatei/);
});

test("accepting declares the roles once, on lines of their own in titleStmt", () => {
  const { producer, reviewer } = source.review;
  const edits = declarationEdits(LETTER, [producer, reviewer]).edits;
  assert.equal(edits.length, 1);
  const after = LETTER.slice(0, edits[0].from) + edits[0].insert + LETTER.slice(edits[0].to);
  assert.match(after, /<\/title>\n        <respStmt xml:id="resp-agent-annotation">.*<\/respStmt>\n        <respStmt xml:id="resp-editor-review">.*<\/respStmt>\n      <\/titleStmt>/);
  assert.deepEqual(declarationEdits(after, [producer, reviewer]).edits, []);
});

test("the transaction that accepts a proposal withdraws it and leaves the others", () => {
  const at = LETTER.indexOf("Reichner");
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const q = { ...p, id: "b", from: LETTER.indexOf("Fuchs"), to: LETTER.indexOf("Fuchs") + 5, text: "Fuchs" };
  const start = EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of([p, q]) }).state;
  // The changes of an accepted proposal: the tags as two insertions and a declaration in the header, named as the acceptance of a.
  const wrapped = start.update({ changes: [{ from: 10, insert: "<!-- -->" }, ...wrapChanges(p.from, p.to, { open: "<persName>", close: "</persName>" })], effects: dropProposal.of("a") }).state;
  assert.equal(wrapped.doc.sliceString(at + 8, at + 8 + 29), "<persName>Reichner</persName>");
  assert.deepEqual(wrapped.field(proposalField).map((x) => `${x.id}:${wrapped.doc.sliceString(x.from, x.to)}`), ["b:Fuchs"]);
});

test("TC-FID-04 tags written around a passage by hand withdraw its proposal, so accepting it later cannot nest the markup", () => {
  const at = LETTER.indexOf("Reichner");
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const q = { ...p, id: "b", from: LETTER.indexOf("Fuchs"), to: LETTER.indexOf("Fuchs") + 5, text: "Fuchs" };
  const start = EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of([p, q]) }).state;
  const byHand = start.update({ changes: wrapChanges(p.from, p.to, { open: '<persName ref="#x">', close: "</persName>" }) }).state;
  assert.deepEqual(byHand.field(proposalField).map((x) => x.id), ["b"]);
});

test("TC-FID-04 an insertion at the start or the end of a passage withdraws its proposal, since it changes the word the proposal names", () => {
  const at = LETTER.indexOf("Reichner");
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const start = EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of([p]) }).state;
  for (const pos of [p.from, p.to]) {
    const typed = start.update({ changes: { from: pos, insert: "s" } }).state;
    assert.deepEqual(typed.field(proposalField), [], `an insertion at ${pos === p.from ? "the start" : "the end"} left the proposal on part of the word`);
  }
  // Inside the passage, also a replacement of one letter by the same.
  const inside = start.update({ changes: { from: at + 3, to: at + 4, insert: LETTER[at + 3] } }).state;
  assert.deepEqual(inside.field(proposalField), []);
});

test("TC-FID-04 a replacement or deletion next to a passage that inserts nothing at its edges leaves the proposal, as „Alle ersetzen“ on the spaces around it does", () => {
  const at = LETTER.indexOf("Reichner");
  assert.equal(LETTER.slice(at - 1, at + 9), " Reichner ", "the passage no longer stands between two spaces");
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const start = EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of([p]) }).state;
  const kept = (/** @type {import("@codemirror/state").EditorState} */ s) => s.field(proposalField).map((x) => s.doc.sliceString(x.from, x.to));
  // The spaces around the passage and one further on replaced by a no-break space in one transaction.
  const changes = [at - 1, at + 8, at - 6].map((from) => ({ from, to: from + 1, insert: "\u00a0" }));
  assert.deepEqual(changes.map((c) => LETTER[c.from]), [" ", " ", " "]);
  assert.deepEqual(kept(start.update({ changes }).state), ["Reichner"]);
  // A deletion that ends at the start and one that begins at the end, each moving up a space.
  assert.deepEqual(kept(start.update({ changes: { from: at - 5, to: at } }).state), ["Reichner"]);
  assert.deepEqual(kept(start.update({ changes: { from: at + 8, to: at + 12 } }).state), ["Reichner"]);
  // An insertion one character away.
  assert.deepEqual(kept(start.update({ changes: { from: at - 1, insert: "x" } }).state), ["Reichner"]);
});

/** A proposal on the first occurrence of `text` in the body of the letter. @param {string} id @param {string} text */
const onBody = (id, text) => {
  const from = LETTER.indexOf(text, LETTER.indexOf("<body"));
  return { id, from, to: from + text.length, element: "placeName", attributes: {}, text, basis: [], doubt: "" };
};
const startWith = (/** @type {any[]} */ proposals) => EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of(proposals) }).state;
const pendingIn = (/** @type {import("@codemirror/state").EditorState} */ s) => s.field(proposalField).map((x) => `${x.id}:${s.doc.sliceString(x.from, x.to)}`);

test("TC-PRO-01 accepting a proposal leaves an adjacent one, on either side, since an end tag before a passage or a start tag after it leaves its word alone", () => {
  // Proposals may touch: „Hotel “ ends where „Westminster“ starts.
  const hotel = onBody("h", "Hotel ");
  const west = onBody("w", "Westminster");
  assert.equal(hotel.to, west.from);
  for (const [accepted, other] of [[west, hotel], [hotel, west]]) {
    const done = startWith([hotel, west]).update({ changes: wrapChanges(accepted.from, accepted.to, { open: "<placeName>", close: "</placeName>" }), effects: dropProposal.of(accepted.id) }).state;
    assert.deepEqual(pendingIn(done), [`${other.id}:${other.text}`], `accepting ${accepted.id} withdrew ${other.id}`);
  }
});

test("TC-PRO-01 an edit at an edge is judged by what then stands against the passage: a letter, a start tag at its start or an unreadable neighbour withdraws it, white space and punctuation leave it", () => {
  const nizza = onBody("n", "Nizza");
  assert.equal(LETTER[nizza.to], ",");
  const start = startWith([nizza]);
  const after = (/** @type {any} */ changes) => pendingIn(start.update({ changes }).state);
  // A replacement that begins at the end and yields a longer word, as „Graz“ turned into „Grazer Str.“.
  assert.deepEqual(after({ from: nizza.to, to: nizza.to + 1, insert: "er Str.," }), []);
  // A replacement that ends at the start and puts a letter or a no-break space there.
  assert.deepEqual(after({ from: nizza.from - 1, to: nizza.from, insert: "X" }), []);
  assert.deepEqual(after({ from: nizza.from - 1, to: nizza.from, insert: "\u00a0" }), ["n:Nizza"]);
  // Punctuation typed at an edge, a start tag opening at the start, an end tag closing at the end.
  assert.deepEqual(after({ from: nizza.from, insert: "(" }), ["n:Nizza"]);
  assert.deepEqual(after({ from: nizza.from, insert: "<hi>" }), []);
  assert.deepEqual(after({ from: nizza.to, insert: "</hi>" }), []);
  // The first character of a tag typed by hand, and a reference against the passage, cannot be classified.
  assert.deepEqual(after({ from: nizza.from, insert: "<" }), []);
  assert.deepEqual(after({ from: nizza.to, insert: "&amp;" }), []);
  // An empty line-break element is neither a start nor an end tag.
  assert.deepEqual(after({ from: nizza.from, insert: "<lb/>" }), []);
});
test("an edit inside a proposal withdraws it, an edit elsewhere moves it", () => {
  const at = LETTER.indexOf("Reichner");
  let state = EditorState.create({ doc: LETTER, extensions: [proposalField] });
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const q = { ...p, id: "b", from: LETTER.indexOf("Fuchs"), to: LETTER.indexOf("Fuchs") + 5, text: "Fuchs" };
  state = state.update({ effects: setProposals.of([p, q]) }).state;
  state = state.update({ changes: { from: 0, insert: "<!-- -->" } }).state;
  assert.deepEqual(state.field(proposalField).map((x) => state.doc.sliceString(x.from, x.to)), ["Reichner", "Fuchs"]);
  const now = state.field(proposalField)[0];
  state = state.update({ changes: { from: now.from + 2, to: now.from + 3, insert: "X" } }).state;
  assert.deepEqual(state.field(proposalField).map((x) => x.id), ["b"]);
  state = state.update({ effects: dropProposal.of("b") }).state;
  assert.deepEqual(state.field(proposalField), []);
});
