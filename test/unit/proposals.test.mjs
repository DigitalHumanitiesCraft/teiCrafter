// Proposals of an outside producer: reading a proposal file against the
// example letter, the refusals at that trust boundary, the declarations an
// acceptance adds, and how an edit withdraws a proposal.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EditorState, history, historyKeymap } from "../../docs/core/vendor/codemirror/codemirror.js";
import { checkAgainstSchema, loadActions, wrapChanges } from "../../docs/core/js/actions.js";
import { declarationEdits, dropProposal, proposalField, readProposals, setProposals, walkOrder } from "../../docs/core/js/proposals.js";
import { schemaReader } from "../../docs/core/js/schema.js";
import { valuesProblem } from "../../docs/core/js/valueeditors.js";
import source from "../editions/szd/edition/edition.js";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const actions = loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8")));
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

test("F1 a proposal whose values the dialog would refuse is not placed: a value outside a closed list, an unknown attribute, a reference no register or lookup stands behind", () => {
  const reader = schemaReader(readFileSync(new URL(`../../docs/${source.schemas.at(-1).url}`, import.meta.url), "utf8"));
  const checked = checkAgainstSchema(loadActions(JSON.parse(readFileSync(new URL("../editions/szd/edition/actions.json", import.meta.url), "utf8"))), reader);
  const sources = { registers: source.registers, authorities: source.authorities, docText: () => LETTER };
  /** @type {import("../../docs/core/js/proposals.js").ValuesCheck} */
  const values = (action, attrs) => valuesProblem(action, attrs, sources, (n, v) => reader.field(action.element, n)?.check(v) ?? "");
  const at = LETTER.indexOf("Reichner");
  const proposals = [
    { id: "planet", text: "Reichner", element: "del", attributes: { rend: "planet", hand: "#nobody" } },
    { id: "script", text: "Reichner", element: "persName", attributes: { ref: "javascript:alert(1)" } },
    { id: "good", text: "Reichner", offset: { from: at, to: at + 8 }, element: "persName", attributes: { ref: "#SZDPER.2188" } },
  ];
  const { placed, refused } = readProposals({ document: "o_szd.1222", proposals }, LETTER, { documentId: "o_szd.1222", actions: checked, values });
  assert.deepEqual(placed.map((p) => p.id), ["good"]);
  assert.deepEqual(
    refused.map((r) => r.id),
    ["planet", "script"],
  );
  assert.match(refused[0].why, /„planet“ ist kein erlaubter Wert von @rend/);
  assert.match(refused[1].why, /„javascript:alert\(1\)“ in @ref verweist auf keinen Eintrag/);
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

test("TC-FID-04 a replacement of the two spaces around a passage and of one more space before it by a no-break space in one transaction, and a deletion at an edge that moves up a space, leave the proposal", () => {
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
  // A zero-width space is neither letter nor punctuation; it separates words, so it leaves the proposal.
  assert.deepEqual(after({ from: nizza.to, insert: "\u200B" }), ["n:Nizza"]);
  assert.deepEqual(after({ from: nizza.from, insert: "<hi>" }), []);
  assert.deepEqual(after({ from: nizza.to, insert: "</hi>" }), []);
  // The first character of a tag typed by hand, and a reference against the passage, cannot be classified.
  assert.deepEqual(after({ from: nizza.from, insert: "<" }), []);
  assert.deepEqual(after({ from: nizza.to, insert: "&amp;" }), []);
  assert.deepEqual(after({ from: nizza.from, insert: "&amp;" }), []);
  // The same behind a hyphen: what follows the hyphen cannot be classified either.
  assert.deepEqual(after({ from: nizza.to, insert: "-&amp;" }), []);
  // An empty line-break element is neither a start nor an end tag.
  assert.deepEqual(after({ from: nizza.from, insert: "<lb/>" }), []);
  // Quotes written around the passage that make it the value of an attribute: its edges then lie inside a tag.
  assert.deepEqual(after([{ from: nizza.from - 1, to: nizza.from, insert: '<seg n="' }, { from: nizza.to, insert: '">' }]), []);
});

test("TC-PRO-01 a passage that becomes part of a word through a tag, a hyphen or an apostrophe is withdrawn, also when the joining letter comes in a later edit", () => {
  const nizza = onBody("n", "Nizza");
  assert.equal(LETTER.slice(nizza.from - 1, nizza.to + 1), " Nizza,");
  /** Applies the edits one transaction after another and returns what is pending. @param {...any} steps */
  const after = (...steps) => {
    let s = startWith([nizza]);
    for (const step of steps) s = s.update({ changes: typeof step === "function" ? step(s.field(proposalField)[0] ?? nizza) : step }).state;
    return pendingIn(s);
  };
  // A sibling element written after the passage with a space before it leaves it; deleting the space joins „Nizza“ and „x“.
  const sibling = { from: nizza.to, to: nizza.to + 1, insert: " <hi>x</hi>" };
  assert.deepEqual(after(sibling), ["n:Nizza"]);
  assert.deepEqual(after(sibling, (/** @type {any} */ p) => ({ from: p.to, to: p.to + 1 })), []);
  // The same mirrored, with the end tag of the sibling before the passage.
  const before = { from: nizza.from - 1, to: nizza.from, insert: "<hi>x</hi> " };
  assert.deepEqual(after(before), ["n:Nizza"]);
  assert.deepEqual(after(before, (/** @type {any} */ p) => ({ from: p.from - 1, to: p.from })), []);
  // A hyphen or an apostrophe alone leaves it, the letter typed behind it joins the words.
  for (const joiner of ["-", "\u2010", "'", "\u2019"]) {
    assert.deepEqual(after({ from: nizza.to, insert: joiner }), ["n:Nizza"], `${joiner} alone`);
    assert.deepEqual(after({ from: nizza.to, insert: joiner }, (/** @type {any} */ p) => ({ from: p.to + 1, insert: "s" })), [], `${joiner} and a letter`);
  }
  assert.deepEqual(after({ from: nizza.to, insert: "-Stadt" }), []);
  assert.deepEqual(after({ from: nizza.from - 1, to: nizza.from, insert: " Groß-" }), []);
  // A hyphen before a digit or a space is no compound: „Nizza-1935“ is not a word that ends the name.
  assert.deepEqual(after({ from: nizza.to, insert: "- " }), ["n:Nizza"]);
});

test("TC-PRO-01 the look through tags walks the tokens of the scanner, so a comment or an attribute value holding „>“ and a tag of any length between the passage and the joining letter withdraw it", () => {
  const constructs = {
    "a comment holding >": "<!-- a>b -->",
    "an attribute value holding >": '<hi rend="a>b">',
    "a start tag of 440 characters": `<hi rend="${"x".repeat(425)}">`,
    "a comment of 2000 characters": `<!-- ${"y".repeat(1990)} -->`,
  };
  for (const [name, construct] of Object.entries(constructs)) {
    // After the passage: „Nizza<construct> den“, then the space deleted, which joins „Nizza“ and „den“.
    const after = LETTER.replace("Nizza, den", `Nizza${construct} den${construct.startsWith("<hi") ? "</hi>" : ""}`);
    const n = { ...onBody("n", "Nizza"), from: after.indexOf("Nizza", after.indexOf("<body")) };
    n.to = n.from + 5;
    const kept = EditorState.create({ doc: after, extensions: [proposalField] }).update({ effects: setProposals.of([n]) }).state;
    assert.deepEqual(pendingIn(kept), ["n:Nizza"], name);
    const space = n.to + construct.length;
    assert.equal(after[space], " ", name);
    assert.deepEqual(pendingIn(kept.update({ changes: { from: space, to: space + 1 } }).state), [], `${name}, after the passage`);
    // A letter typed in place of the space joins them as well, and a space typed there leaves it.
    assert.deepEqual(pendingIn(kept.update({ changes: { from: space, to: space + 1, insert: "s" } }).state), [], `${name}, a letter typed after the passage`);
    assert.deepEqual(pendingIn(kept.update({ changes: { from: space, insert: " " } }).state), ["n:Nizza"], `${name}, a space typed after the passage`);
    // Before the passage mirrored: an empty sibling element or the comment between the space and the passage, and a letter typed in place of the space.
    const close = construct.startsWith("<hi") ? "</hi>" : construct;
    const open = construct.startsWith("<hi") ? construct : "";
    const before = LETTER.replace(" Nizza, den", ` ${open}${close}Nizza, den`);
    const b = { ...onBody("n", "Nizza"), from: before.indexOf("Nizza", before.indexOf("<body")) };
    b.to = b.from + 5;
    const left = EditorState.create({ doc: before, extensions: [proposalField] }).update({ effects: setProposals.of([b]) }).state;
    assert.deepEqual(pendingIn(left), ["n:Nizza"], name);
    const gap = b.from - close.length - open.length - 1;
    assert.equal(before[gap], " ", name);
    assert.deepEqual(pendingIn(left.update({ changes: { from: gap, to: gap + 1, insert: "s" } }).state), [], `${name}, a letter typed before the passage`);
  }
});

test("TC-PRO-01 what the judgement of an edge read is kept between edits only while it holds: an edit that moves tokens, and one that ends the place where the scanner stopped, make it read again", () => {
  const placed = (/** @type {string} */ doc) => {
    const from = doc.indexOf("Nizza", doc.indexOf("<body"));
    return EditorState.create({ doc, extensions: [proposalField] }).update({ effects: setProposals.of([{ ...onBody("n", "Nizza"), from, to: from + 5 }]) }).state;
  };
  // A bare „>“ before the passage, so its judgement reads one character. „<!--“ typed apart from it makes the text up to the passage a comment, which then stands at its start and is judged by the tag rule; a whole comment typed there moves no token behind it.
  const bare = LETTER.replace(" Nizza, den", " Wort Ort -->Nizza, den");
  const word = bare.indexOf("Wort Ort") + 4;
  assert.deepEqual(pendingIn(placed(bare)), ["n:Nizza"]);
  assert.deepEqual(pendingIn(placed(bare).update({ changes: { from: word, insert: "<!--" } }).state), []);
  assert.deepEqual(pendingIn(placed(bare).update({ changes: { from: word, insert: "<!-- x -->" } }).state), ["n:Nizza"]);
  // Inserting "&" before "amp;" turns text at the start edge into a reference, which withdraws the proposal.
  const refDoc = LETTER.replace(" Nizza, den", " foo amp;Nizza, den");
  const ampAt = refDoc.indexOf("amp;Nizza");
  assert.deepEqual(pendingIn(placed(refDoc).update({ changes: { from: ampAt, insert: "&" } }).state), []);
  // Breaking a comment touching either edge withdraws the proposal even though the new reach shrinks.
  const startComment = LETTER.replace(" Nizza, den", " foo <!-- comment -->Nizza, den");
  const openAt = startComment.indexOf("<!-- comment -->");
  assert.deepEqual(pendingIn(placed(startComment).update({ changes: { from: openAt, to: openAt + 4 } }).state), []);
  const endComment = LETTER.replace("Nizza, den", "Nizza<!-- comment --> foo, den");
  const closeAt = endComment.indexOf("--> foo");
  assert.deepEqual(pendingIn(placed(endComment).update({ changes: { from: closeAt, to: closeAt + 3 } }).state), []);
  // A processing instruction without a target stops the scanner before the passage, so its judgement cannot read past it. A letter typed there, which moves no token, lets the scanner read on, and the space deleted before the comment at the start of the passage is then judged.
  const stopped = LETTER.replace(" Nizza, den", " <? x?>Wort <!--c-->Nizza, den");
  let s = placed(stopped);
  s = s.update({ changes: { from: stopped.indexOf("<? x?>") + 2, insert: "p" } }).state;
  assert.deepEqual(pendingIn(s), ["n:Nizza"]);
  const space = s.doc.toString().indexOf("Wort <!--c-->") + 4;
  assert.deepEqual(pendingIn(s.update({ changes: { from: space, to: space + 1 } }).state), []);
});

test("TC-PRO-01 an empty element directly at an edge withdraws the proposal: it is neither the start tag nor the end tag the tag rule allows, and whether a line break divides a word depends on its @break, which the rule does not read", () => {
  const conte = onBody("c", "Conte");
  const line = LETTER.slice(conte.to, LETTER.indexOf("<lb/>", conte.to) + 5);
  assert.match(line, /^\n\s*<lb\/>$/);
  const start = startWith([conte]);
  // The newline and the indentation deleted: „Conte<lb/>di“.
  assert.deepEqual(pendingIn(start.update({ changes: { from: conte.to, to: conte.to + line.length - 5 } }).state), []);
  // Newline, indentation and the element deleted: „Contedi“, a word.
  assert.deepEqual(pendingIn(start.update({ changes: { from: conte.to, to: conte.to + line.length } }).state), []);
  // A space typed after the element changes nothing the rule reads.
  assert.deepEqual(pendingIn(start.update({ changes: { from: conte.to + line.length, insert: " " } }).state), ["c:Conte"]);
});

test("TC-PRO-01 an edit after which the characters at an edge are what they were withdraws nothing: undoing an acceptance leaves the adjacent proposal", () => {
  const hotel = onBody("h", "Hotel ");
  const west = onBody("w", "Westminster");
  const undo = /** @type {any} */ (historyKeymap.find((k) => k.key === "Mod-z")).run;
  let s = EditorState.create({ doc: LETTER, extensions: [proposalField, history()] }).update({ effects: setProposals.of([hotel, west]) }).state;
  s = s.update({ changes: wrapChanges(west.from, west.to, { open: "<placeName>", close: "</placeName>" }), effects: dropProposal.of("w") }).state;
  assert.deepEqual(pendingIn(s), ["h:Hotel "]);
  /** @type {any} */
  let undone = null;
  undo({ state: s, dispatch: (/** @type {any} */ tr) => (undone = tr.state) });
  assert.equal(undone.doc.toString(), LETTER);
  assert.deepEqual(pendingIn(undone), ["h:Hotel "]);
  // A producer may propose part of a word; an empty comment written at its end leaves the letters on either side as they were.
  const part = onBody("p", "Westmin");
  const commented = startWith([part]).update({ changes: { from: part.to, insert: "<!---->" } }).state;
  assert.deepEqual(pendingIn(commented), ["p:Westmin"]);
});

test("TC-FID-04 „Alle ersetzen“ of every space by a no-break space withdraws the proposal: the tags then hold a no-break space, which no XML name or white space allows, so the text before the passage cannot be read", () => {
  const at = LETTER.indexOf("Reichner");
  const p = { id: "a", from: at, to: at + 8, element: "persName", attributes: {}, text: "Reichner", basis: [], doubt: "" };
  const start = EditorState.create({ doc: LETTER, extensions: [proposalField] }).update({ effects: setProposals.of([p]) }).state;
  const changes = [...LETTER.matchAll(/ /g)].map((m) => ({ from: /** @type {number} */ (m.index), to: /** @type {number} */ (m.index) + 1, insert: " " }));
  assert.ok(changes.some((c) => c.from === at - 1));
  assert.deepEqual(start.update({ changes }).state.field(proposalField), []);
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

test("TC-PRO-01 typing with two hundred pending proposals behind line breaks scans the text at most once per key, and not at all where no edit comes near an edge whose neighbour is markup", (t) => {
  // The longest work of the repository, with a proposal on the word after two hundred of its line breaks, spread over the whole body.
  const text = readFileSync(new URL("../editions/szd/data/werke/o_szd.273.tei.xml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const lb = /<lb\/>(\p{L}{4,})/gu;
  lb.lastIndex = text.indexOf("<body");
  const words = [...text.matchAll(lb)].filter((m) => /** @type {number} */ (m.index) > text.indexOf("<body"));
  const proposals = Array.from({ length: 200 }, (_, i) => {
    const m = words[Math.floor((i * words.length) / 200)];
    const from = /** @type {number} */ (m.index) + 5;
    return { id: `p${i}`, from, to: from + m[1].length, element: "persName", attributes: {}, text: m[1], basis: [], doubt: "" };
  });
  assert.equal(proposals.length, 200);
  // The field hands the scanner the whole new text as a string, and nothing else here asks for it, so the strings made of the whole text are the scans. A count does not depend on the load of the machine.
  const whole = Object.getPrototypeOf(Object.getPrototypeOf(EditorState.create({ doc: text }).doc));
  const toString = whole.toString;
  let scans = 0;
  whole.toString = /** @this {{ length: number }} */ function () {
    if (this.length >= text.length) scans += 1;
    return toString.call(this);
  };
  t.after(() => {
    whole.toString = toString;
  });
  let state = EditorState.create({ doc: text, extensions: [proposalField] }).update({ effects: setProposals.of(proposals) }).state;
  assert.equal(scans, 1, "loading the proposals scans once for all of them, which also shows that the count sees a scan");
  /** Scans for each of twenty keys typed from a position on. @param {() => number} where @param {string} key */
  const perKey = (where, key) =>
    Array.from({ length: 20 }, () => {
      const before = scans;
      state = state.update({ changes: { from: where(), insert: key } }).state;
      return scans - before;
    });
  const each = (/** @type {number} */ n) => Array(20).fill(n);
  const far = text.indexOf("einige wenige") + 7;
  assert.ok(far > proposals[0].to && far < proposals[199].from && !/[<>]/.test(text.slice(far - 10, far + 10)), "the far place lies in plain text between proposals");
  assert.ok(proposals.every((p) => p.to <= far || p.from >= far + 10), "no proposal lies at the far place");
  // Letters typed far from every edge: no scan at all.
  assert.deepEqual(perKey(() => far, "x"), each(0), "letters far from every edge");
  // A hyphen may close a comment and so move every token behind it, which only a scan can tell: one scan, shared by all four hundred edges.
  assert.deepEqual(perKey(() => far, "-"), each(1), "hyphens far from every edge");
  // Spaces typed just before the line break of a proposal: the empty element is a boundary the judgement stops at, so no scan.
  assert.deepEqual(perKey(() => state.field(proposalField)[100].from - 5, " "), each(0), "spaces before the line break of a proposal");
  assert.equal(state.field(proposalField).length, 200);
  // A letter typed onto the word of a proposal is judged, and withdraws it: one scan for that edge.
  assert.deepEqual(perKey(() => state.field(proposalField)[0].to, "x"), each(1), "a letter judged at an edge");
  assert.equal(state.field(proposalField).length, 180);
});
test("TC-EDT-03 a proposal is placed by the rule of passages of the edition: over whole words it takes their elements, and where the edition admits no markup it is not placed", () => {
  const words = readFileSync(new URL("../editions/words/data/words.tei.xml", import.meta.url), "utf8");
  const two = 'karl</w> <w xml:id="w4" lemma="der">der';
  const proposals = [{ id: "a", text: two, element: "persName" }];
  const open = readProposals({ proposals }, words, { documentId: "", actions, passage: { only: null, blocks: ["p"] } });
  const from = words.indexOf('<w xml:id="w3"');
  assert.deepEqual(open.placed.map((p) => [p.from, p.to]), [[from, words.indexOf("der</w>") + 7]]);
  // An edition that admits only its line-break element in a passage, as the actions refuse the same selection.
  assert.deepEqual(readProposals({ proposals }, words, { documentId: "", actions, passage: { only: ["lb"], blocks: ["p"] } }).placed, []);
  const broken = 'gro<lb n="2" facs="#z2" break="no"/>ße';
  assert.equal(readProposals({ proposals: [{ id: "b", text: broken, element: "persName" }] }, words, { documentId: "", actions, passage: { only: [], blocks: ["p"] } }).placed.length, 0);
  assert.equal(readProposals({ proposals: [{ id: "b", text: broken, element: "persName" }] }, words, { documentId: "", actions, passage: { only: ["lb"], blocks: ["p"] } }).placed.length, 1);
});

/** A document whose title repeats words of its body. @param {string} body */
const withTitle = (body) => `<TEI><teiHeader><fileDesc><titleStmt><title>Brief an Anna Meingast</title></titleStmt></fileDesc></teiHeader><text><body>${body}</body></text></TEI>`;
/** Reads proposals for a document without a declared identifier. @param {string} text @param {any[]} proposals */
const readIn = (text, proposals) => readProposals({ proposals }, text, { documentId: "", actions });
/** The text before each placed passage, to tell equal words apart. @param {string} text @param {import("../../docs/core/js/proposals.js").Proposal[]} placed */
const beforeEach = (text, placed) => placed.map((p) => text.slice(p.from - 4, p.to));

test("TC-PRO-01 a proposal is looked for in the text alone: not in the header, an attribute or a comment", () => {
  const text = withTitle('<p n="Meingast"><!-- Meingast -->Frau Meingast</p>');
  const { placed, stale } = readIn(text, [{ id: "a", text: "Meingast", element: "persName" }]);
  assert.deepEqual([beforeEach(text, placed), stale], [["rau Meingast"], []]);
});

test("TC-PRO-01 context and passage are compared without regard to indentation, line breaks and tags, and a context that fits nowhere places nothing among several words", () => {
  const text = withTitle("<p>\n          <lb/>Herr Fuchs kam.\n          <lb/>Mit <hi>Gruss</hi> Fuchs\n          <lb/>in   Eile</p>");
  const { placed, stale } = readIn(text, [
    { id: "a", text: "Fuchs", context: { before: "kam.\n  <lb/>Mit Gruss " }, element: "persName" },
    { id: "b", text: "Fuchs", context: { before: "Frau " }, element: "persName" },
    { id: "c", text: "Fuchs in Eile", element: "orgName" },
  ]);
  assert.deepEqual(beforeEach(text, placed), ["hi> Fuchs"]);
  assert.deepEqual(stale.map((s) => s.id), ["b"], "the word stands twice, and neither place has the context");
  const alone = readIn(text, [{ id: "c", text: "Fuchs in Eile", element: "orgName" }]).placed;
  assert.equal(alone[0].text, "Fuchs\n          <lb/>in   Eile");
});

test("TC-PRO-01 a whole word comes before a part of one, and a numbered occurrence decides among places with the same context", () => {
  const text = withTitle("<p>Im Roman Rom, sagt er, und Rom, sagt sie.</p>");
  assert.deepEqual(beforeEach(text, readIn(text, [{ id: "a", text: "Rom", element: "placeName" }]).placed), ["man Rom"]);
  const second = readIn(text, [{ id: "a", text: "Rom", context: { after: ", sagt" }, occurrence: 3, element: "placeName" }]).placed;
  assert.deepEqual(beforeEach(text, second), ["und Rom"]);
});

test("TC-PRO-01 white space at the edges of a proposed text stays outside the mark", () => {
  const text = withTitle("<p>Frau Meingast kam</p>");
  const { placed } = readIn(text, [{ id: "a", text: " Meingast ", element: "persName" }]);
  assert.equal(placed[0].text, "Meingast");
});

test("TC-PRO-01 two proposals with one identifier stay two, so a decision names the one shown", () => {
  const text = withTitle("<p>Fuchs in Rom</p>");
  const { placed } = readIn(text, [{ id: "x", text: "Fuchs", element: "persName" }, { id: "x", text: "Rom", element: "placeName" }]);
  assert.deepEqual(placed.map((p) => p.id), ["x", "x-2"]);
});

test("TC-PRO-01 a passage that already stands in the proposed element is counted as marked, and overlapping proposals as such", () => {
  const text = withTitle('<p><persName ref="#SZDPER.1">Fuchs</persName> in Rom am Tiber</p>');
  const read = readIn(text, [
    { id: "a", text: "Fuchs", element: "persName", attributes: { ref: "#SZDPER.1" } },
    { id: "b", text: "Rom am Tiber", element: "placeName" },
    { id: "c", text: "Rom", element: "placeName" },
  ]);
  assert.deepEqual([read.placed.map((p) => p.id), read.marked.map((p) => p.id), read.overlapping.map((p) => p.id), read.stale], [["b"], ["a"], ["c"], []]);
});

/** The ids in the order of the walk. @param {import("../../docs/core/js/proposals.js").Proposal[]} placed */
const walk = (placed) => walkOrder(placed, placed).map((p) => p.id);
const PARTS_LETTER = withTitle("<div><p>\n<lb/>Nizza, den 4. Januar</p>\n<p>\n<lb/>Liebe Frau Meingast!</p>\n<p>Text</p>\n<p>Mit Gruss</p>\n<p>Stefan Zweig</p></div>");
const PARTS_PROPOSED = [
  { id: "date", text: "Nizza, den 4. Januar", element: "dateline" },
  { id: "nizza", text: "Nizza", element: "placeName" },
  { id: "greet", text: "Mit Gruss", element: "salute", within: "closer" },
  { id: "name", text: "Stefan Zweig", element: "persName" },
  { id: "sign", text: "Stefan Zweig", element: "signed" },
  { id: "half", text: "Liebe Frau", element: "salute" },
];

test("TC-PRO-01 a proposal for a part of the text takes its whole paragraph, stands beside the names inside it, and one that leaves text out is refused with the reason", () => {
  const { placed, refused, overlapping } = readIn(PARTS_LETTER, PARTS_PROPOSED);
  assert.deepEqual(placed.map((p) => p.id), ["date", "nizza", "greet", "sign", "name"]);
  assert.deepEqual(overlapping, []);
  assert.deepEqual(refused.map((r) => r.id), ["half"]);
  assert.match(refused[0].why, /ganzen Text des Absatzes/);
  assert.equal(placed[0].part, true);
  assert.equal(placed[1].part, undefined);
  // Parts at the end of the text join their parent from the back, so the walk begins with the last of them.
  assert.deepEqual(walk(placed), ["date", "nizza", "sign", "name", "greet"]);
  const front = readIn(PARTS_LETTER, [PARTS_PROPOSED[0], { id: "salute", text: "Liebe Frau Meingast!", element: "salute" }]).placed;
  assert.deepEqual(walk(front), ["date", "salute"], "parts that begin the text join from the front");
  assert.deepEqual(walk(placed.filter((p) => p.id !== "sign")), ["date", "nizza", "greet", "name"]);
});

test("TC-PRO-01 deciding a part leaves the names in it, and deciding a name leaves the part around it", () => {
  const { placed } = readIn(PARTS_LETTER, PARTS_PROPOSED);
  let state = EditorState.create({ doc: PARTS_LETTER, extensions: [proposalField] }).update({ effects: setProposals.of(placed) }).state;
  const at = PARTS_LETTER.indexOf("<p>Stefan");
  state = state.update({ changes: [{ from: at, to: at + 3, insert: "<closer><signed>" }, { from: at + 15, to: at + 19, insert: "</signed></closer>" }], effects: dropProposal.of("sign") }).state;
  const text = () => state.doc.toString();
  const shown = () => state.field(proposalField).map((p) => `${p.id}:${text().slice(p.from, p.to)}:${p.text === text().slice(p.from, p.to)}`);
  assert.ok(shown().includes("name:Stefan Zweig:true"), shown().join("\n"));
  const nizza = text().indexOf("Nizza");
  state = state.update({ changes: [{ from: nizza, insert: "<placeName>" }, { from: nizza + 5, insert: "</placeName>" }], effects: dropProposal.of("nizza") }).state;
  assert.ok(shown().includes("date:<placeName>Nizza</placeName>, den 4. Januar:true"), shown().join("\n"));
});

test("TC-PRO-01 parts at the end come from the back also before a postscript, a page break or a comment, and a letter of parts alone begins at the front", () => {
  const ends = [
    { id: "greet", text: "Mit Gruss", element: "salute", within: "closer" },
    { id: "sign", text: "Stefan", element: "signed" },
  ];
  const all = [...actions, { ...actions.find((a) => a.element === "signed"), id: "postscript", element: "p", within: "postscript" }];
  const read = (/** @type {string} */ body, /** @type {any[]} */ proposals) => readProposals({ proposals }, withTitle(body), { documentId: "", actions: /** @type {any} */ (all) });
  for (const tail of ["<postscript><p>PS</p></postscript>", '<pb n="2"/>', "<!-- Ende -->"]) assert.deepEqual(walk(read(`<p>Text</p><p>Mit Gruss</p><p>Stefan</p>${tail}`, ends).placed), ["sign", "greet"], tail);
  const parts = [{ id: "date", text: "Nizza", element: "dateline" }, { id: "salute", text: "Liebe Anna", element: "salute", within: "opener" }];
  const ps = [{ id: "ps1", text: "PS Komm", element: "p", within: "postscript" }, { id: "ps2", text: "Bald", element: "p", within: "postscript" }];
  const full = read("<p>Nizza</p><p>Liebe Anna</p><p>Mit Gruss</p><p>Stefan</p><p>PS Komm</p><p>Bald</p>", [...parts, ...ends, ...ps]);
  assert.deepEqual(walk(full.placed), ["date", "salute", "ps2", "ps1", "sign", "greet"]);
  assert.deepEqual(read("<p>Text</p><postscript><p>PS Komm</p></postscript>", ps.slice(0, 1)).marked.map((p) => p.id), ["ps1"]);
});

test("TC-PRO-01 the context decides also where one place runs over a line end, and occurrences count all places", () => {
  const text = withTitle("<p>Gruss an Frau Meingast heute. Ich sah Frau\n<lb/>Meingast in Rom, Frau Meingast.</p>");
  const at = (/** @type {any} */ more) => readIn(text, [{ id: "a", text: "Frau Meingast", element: "persName", ...more }]).placed.map((p) => text.slice(p.from - 4, p.from));
  assert.deepEqual(at({ context: { before: "Ich sah ", after: " in Rom" } }), ["sah "]);
  assert.deepEqual(at({ occurrence: 3 }), ["Rom,".slice(1) + " "]);
  assert.deepEqual(at({ occurrence: 7 }), []);
  assert.deepEqual(readIn(withTitle("<p>Ein Roman</p>"), [{ id: "a", text: "Rom", context: { before: "nach " }, element: "placeName" }]).stale.length, 1);
  assert.deepEqual(readIn(withTitle("<p>Herr Fuchs</p>"), [{ id: "a", text: 'Herr <gap reason="illegible"/> Fuchs', element: "persName" }]).stale.length, 1);
});

test("TC-PRO-01 undoing an acceptance leaves the part around it and the name inside it, and a paragraph made a part by hand as well", () => {
  const { placed } = readIn(PARTS_LETTER, PARTS_PROPOSED);
  const start = EditorState.create({ doc: PARTS_LETTER, extensions: [proposalField] }).update({ effects: setProposals.of(placed) }).state;
  const ids = (/** @type {any} */ state) => state.field(proposalField).map((/** @type {any} */ p) => p.id);
  /** Writes changes and takes them back. @param {any} changes @param {string} [decided] */
  const there = (changes, decided) => {
    const tr = start.update({ changes, effects: decided ? dropProposal.of(decided) : [] });
    return { after: ids(tr.state), back: ids(tr.state.update({ changes: tr.changes.invert(start.doc) }).state) };
  };
  const nizza = PARTS_LETTER.indexOf("Nizza");
  assert.deepEqual(there([{ from: nizza, insert: "<placeName>" }, { from: nizza + 5, insert: "</placeName>" }], "nizza").back, ["date", "greet", "sign", "name"]);
  const at = PARTS_LETTER.indexOf("<p>Stefan");
  const part = [{ from: at, to: at + 3, insert: "<closer><signed>" }, { from: at + 15, to: at + 19, insert: "</signed></closer>" }];
  assert.deepEqual(there(part, "sign").back, ["date", "nizza", "greet", "name"]);
  assert.ok(there(part).after.includes("name"));
  assert.ok(!there([{ from: at + 3, insert: "<persName>" }, { from: at + 15, insert: "</persName>" }]).after.includes("name"), "a mark written around the passage by hand withdraws it");
});

test("TC-PRO-01 a line break without white space parts the words of a context, and a context that fits nowhere leaves the proposal out, also with an occurrence", () => {
  const text = withTitle("<p>Fuchs, sagt sie. Aus Wien<lb/>kam Fuchs, sagt er.</p>");
  const at = (/** @type {any} */ more) => readIn(text, [{ id: "a", text: "Fuchs", element: "persName", ...more }]).placed.map((p) => text.slice(p.from - 4, p.from));
  assert.deepEqual(at({ context: { before: "Wien kam ", after: ", sagt" } }), ["kam "]);
  assert.deepEqual(at({ context: { before: "Wien kam " } }), ["kam "]);
  assert.deepEqual(at({ context: { before: "Frau " }, occurrence: 2 }), []);
  assert.deepEqual(at({ context: { after: ", sagt" }, occurrence: 2 }), ["kam "]);
});

test("TC-PRO-01 a name that fills its paragraph leaves the part around it when it is accepted first, and when that is undone", () => {
  const text = withTitle("<p>Text</p><p>\n<lb/>Stefan[?]\n</p>");
  const { placed } = readIn(text, [{ id: "sign", text: "Stefan[?]", element: "signed" }, { id: "name", text: "Stefan[?]", element: "persName" }]);
  assert.equal(placed.length, 2);
  const start = EditorState.create({ doc: text, extensions: [proposalField] }).update({ effects: setProposals.of(placed) }).state;
  const at = text.indexOf("Stefan");
  const tr = start.update({ changes: [{ from: at, insert: "<persName>" }, { from: at + 9, insert: "</persName>" }], effects: dropProposal.of("name") });
  const left = tr.state.field(proposalField);
  assert.deepEqual(left.map((/** @type {any} */ p) => p.id), ["sign"]);
  assert.match(left[0].text, /<persName>Stefan\[\?\]<\/persName>$/);
  assert.deepEqual(tr.state.update({ changes: tr.changes.invert(start.doc) }).state.field(proposalField).map((/** @type {any} */ p) => p.id), ["sign"]);
});

test("TC-PRO-01 many places of one name are read once for all proposals", () => {
  const text = withTitle(Array.from({ length: 4000 }, (_, i) => `<p>Absatz ${i} sagt Fuchs in ${i} Worten, und so geht es eine Weile fort, bis die Zeile voll ist.</p>`).join("\n"));
  const proposals = Array.from({ length: 50 }, (_, i) => ({ id: `n${i}`, text: "Fuchs", element: "persName", context: { before: `Absatz ${i * 50} sagt ` } }));
  const began = performance.now();
  assert.equal(readIn(text, proposals).placed.length, 50);
  assert.ok(performance.now() - began < 3000, `${performance.now() - began} ms`);
});
