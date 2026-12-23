// Handing in (js/handin.js, TC-COL-05): several persons, stops and decisions,
// what each is told about the sections, and a write that overtook another.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { carryOn, handIn, mergeState, noticeText, problemText, stopText } from "../../docs/core/js/handin.js";
import { StoreError } from "../../docs/core/js/store.js";
import { readWork, takeSection, writeWork } from "../../docs/core/js/workfile.js";
import { APPARATUS, DOCUMENT, exampleFiles, exampleRun, slots, WORK } from "./handin-example.mjs";
import { memoryStore, simulate } from "./handin-simulation.mjs";

const files = exampleFiles();
const BASE = { commit: "c0", files };

/** @param {string} text @param {[string, string][]} pairs */
function edit(text, pairs) {
  let out = text;
  for (const [a, b] of pairs) {
    assert.equal(out.split(a).length, 2, `${a} stands once`);
    out = out.replace(a, () => b);
  }
  return out;
}
/** The files after edits of the text and a section taken. @param {[string, string][]} pairs @param {{ person: string, section: string } | null} [take] @param {Record<string, string>} [from] */
const state = (pairs, take = null, from = files) => ({
  ...from,
  [DOCUMENT]: edit(from[DOCUMENT], pairs),
  ...(take ? { [WORK]: writeWork(/** @type {any} */ (takeSection(/** @type {any} */ (readWork(from[WORK], DOCUMENT).work), take.section, take.person, "2026-12-22"))) } : {}),
});
const from = (/** @type {any} */ store, /** @type {any} */ base, /** @type {any} */ own, /** @type {string} */ person, /** @type {any} */ more = {}) =>
  handIn({ store, base, files: own, document: DOCUMENT, workPath: WORK, person, draft: `draft-of-${person}`, message: `${person} hands in`, slots, ...more });
const told = (/** @type {any} */ r) => r.notices.map((/** @type {any} */ n) => [n.kind, n.section, n.person]);
const newest = (/** @type {any} */ store) => store.states.get(store.head()).files;

const KARL = /** @type {[string, string]} */ ([">karl<", ">Karl<"]);
const SPRACH = /** @type {[string, string]} */ ([">ſprach<", ">sprach<"]);
const NIZZA = /** @type {[string, string]} */ ([">Nizza</w>", ">Nitza</w>"]);

test("two and three persons with random edits lose nothing, damage nothing and overwrite nothing unseen", async () => {
  /** @type {Record<string, number>} */
  const total = {};
  for (let seed = 1; seed <= 60; seed++) {
    const r = await simulate(exampleRun(seed, 6));
    assert.deepEqual(r.failures, [], `seed ${seed}`);
    for (const [k, n] of Object.entries(r.counts)) total[k] = (total[k] ?? 0) + n;
  }
  // The runs reach what they are for.
  for (const k of ["came together", "came together after decisions", "own identifiers moved on", "a state in between brought back in", "stop word", "stop removedUnder", "stop record", "notice takenOver", "notice sectionTaken", "notice changedByOthers"]) assert.ok(total[k] > 0, k);
});

test("a section somebody else has taken over does not stop a hand-in, and both persons are told", async () => {
  const store = memoryStore(files);
  // Anna has the first section and works in it.
  const a = await from(store, BASE, state([], { person: "anna", section: "s1" }), "anna");
  assert.ok(a.done);
  // Berta takes it over, changes a word and hands in first.
  const b = await from(store, a.state, state([SPRACH], { person: "berta", section: "s1" }, /** @type {any} */ (a.state.files)), "berta");
  assert.ok(b.done);
  assert.deepEqual(told(b), []);
  // Anna hands in another word of the section.
  const again = await from(store, a.state, state([KARL], null, /** @type {any} */ (a.state.files)), "anna");
  assert.ok(again.done);
  assert.deepEqual(told(again), [["takenOver", "s1", "berta"]]);
  assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], [SPRACH, KARL]));
  assert.equal(noticeText(again.notices[0]), "Den Abschnitt „Teil 1“ hat inzwischen berta übernommen. Deine Änderungen wurden dazugelegt.");
  // Berta learns it with the next state.
  const later = await from(store, b.state, b.state.files, "berta");
  assert.ok(later.done);
  assert.deepEqual(told(later), [["changedByOthers", "s1", "berta"]]);
  // A comment is open to everybody and is nothing to tell.
  const commented = {
    ...later.state.files,
    [DOCUMENT]: edit(/** @type {string} */ (later.state.files[DOCUMENT]), [[">ſeinem<", `><anchor xml:id="start_7"/>ſeinem<anchor xml:id="end_7"/><`]]),
    [APPARATUS]: edit(files[APPARATUS], [["<listApp>", `<listApp>\n      <app from="#start_7" to="#end_7" type="textual"><note xml:lang="de">Neu.</note></app>`]]),
  };
  const c = await from(store, later.state, commented, "clara");
  assert.ok(c.done);
  assert.deepEqual(told(c), []);
  const last = await from(store, later.state, later.state.files, "berta");
  assert.ok(last.done);
  assert.deepEqual(told(last), []);
});

test("of two persons who take the same free section the first to hand in has it, and the second is told", async () => {
  const store = memoryStore(files);
  await from(store, BASE, state([], { person: "anna", section: "s1" }), "anna");
  const r = await from(store, BASE, state([KARL], { person: "berta", section: "s1" }), "berta");
  assert.ok(r.done);
  assert.deepEqual(told(r), [["takenOver", "s1", "anna"], ["sectionTaken", "s1", "anna"]]);
  assert.equal(readWork(newest(store)[WORK], DOCUMENT).work?.sections[0].person, "anna");
});

test("the same word stops the hand-in, nothing is written, and a decision goes on from there", async () => {
  const store = memoryStore(files);
  await from(store, BASE, state([[">karl<", ">Carl<"]]), "berta");
  const r = await from(store, BASE, state([KARL, NIZZA]), "anna");
  assert.ok(!r.done);
  assert.deepEqual([r.stops.map((s) => [s.kind, s.id]), store.head()], [[["word", "w3"]], "c1"]);
  assert.equal(stopText(r.stops[0]), "Zwei Personen haben dieses Wort geändert.");
  const done = await from(store, r.base, r.files, "anna", { decisions: { [r.stops[0].key]: "mine" } });
  assert.ok(done.done);
  assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], [KARL, NIZZA]));
});

test("a decision counts only for the version that was shown", async () => {
  const store = memoryStore(files);
  await from(store, BASE, state([[">karl<", ">Carl<"]]), "berta");
  const r = await from(store, BASE, state([KARL]), "anna");
  assert.ok(!r.done);
  // Before Anna decides, somebody changes the word once more.
  store.states.get("c1").files = state([[">karl<", ">Charles<"]]);
  const next = await from(store, r.base, r.files, "anna", { decisions: { [r.stops[0].key]: "mine" } });
  assert.ok(!next.done);
  assert.equal(next.stops[0].latest, `<w xml:id="w3" lemma="Karl">Charles</w>`);
});

test("only files that changed are written, and nothing at all when the newest state holds everything", async () => {
  const store = memoryStore(files);
  /** @type {string[][]} */
  const written = [];
  const write = store.write;
  store.write = (/** @type {any} */ request) => {
    written.push(Object.keys(request.files));
    return write(request);
  };
  await from(store, BASE, state([KARL]), "anna");
  await from(store, BASE, state([KARL]), "berta");
  await from(store, BASE, state([], { person: "berta", section: "s2" }), "berta");
  assert.deepEqual(written, [[DOCUMENT], [WORK]]);
});

test("a state that came between is brought back in, also where the server let the write pass", async () => {
  const store = memoryStore(files);
  store.overtake = () => true;
  store.before = async () => {
    store.before = async () => {};
    await from(store, BASE, state([SPRACH], { person: "berta", section: "s2" }), "berta");
  };
  const r = await from(store, BASE, state([KARL]), "anna");
  assert.ok(r.done);
  assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], [SPRACH, KARL]));
  assert.equal(readWork(newest(store)[WORK], DOCUMENT).work?.sections[1].person, "berta");
  assert.equal(r.state.files[DOCUMENT], newest(store)[DOCUMENT]);
});

test("where the state in between changed the same word it is restored before the places are shown", async () => {
  const store = memoryStore(files);
  store.overtake = () => true;
  const theirs = state([[">karl<", ">Carl<"], SPRACH]);
  store.before = async () => {
    store.before = async () => {};
    await from(store, BASE, theirs, "berta");
  };
  const r = await from(store, BASE, state([KARL]), "anna");
  assert.ok(!r.done);
  assert.deepEqual(r.stops.map((s) => s.id), ["w3"]);
  assert.equal(newest(store)[DOCUMENT], theirs[DOCUMENT]);
  assert.equal(r.files[DOCUMENT], state([KARL])[DOCUMENT]);
});

test("where a third hand-in keeps it from being restored the error names the commit that holds it", async () => {
  const store = memoryStore(files);
  store.overtake = () => true;
  let step = 0;
  store.before = async () => {
    // Berta comes between; before her state is back, Clara changes the same word on top of the own one.
    if (++step === 1) await store.write({ expected: store.head(), files: state([[">karl<", ">Carl<"]]), message: "berta", watch: [] });
    if (step === 3) await store.write({ expected: store.head(), files: state([[">karl<", ">Karol<"]]), message: "clara", watch: [] });
  };
  await assert.rejects(from(store, BASE, state([KARL]), "anna"), (/** @type {any} */ e) => {
    assert.ok(e instanceof StoreError);
    assert.deepEqual([e.kind, e.detail], ["overtaken", "c1"]);
    assert.ok(problemText(e).includes("c1"));
    return true;
  });
  assert.equal(store.states.get("c1").files[DOCUMENT], state([[">karl<", ">Carl<"]])[DOCUMENT]);
});

test("others who keep handing in end in an answer to try later, not in an endless loop", async () => {
  const store = memoryStore(files);
  let n = 0;
  store.before = async () => {
    const before = store.before;
    store.before = async () => {};
    await store.write({ expected: store.head(), files: { [DOCUMENT]: edit(files[DOCUMENT], [[">Nizza</w>", `>Nizza${++n}</w>`]]) }, message: "berta", watch: [] });
    store.before = before;
  };
  await assert.rejects(from(store, BASE, state([KARL]), "anna"), (/** @type {any} */ e) => e.kind === "busy" && e.wait > 0);
  assert.equal(n, 6);
});

test("a work file that cannot be read stops, and a document without one needs none", () => {
  const r = mergeState({ document: DOCUMENT, workPath: WORK, base: files, mine: files, latest: { ...files, [WORK]: "{" }, person: "anna", slots });
  assert.ok(!r.ok);
  assert.deepEqual(r.stops.map((s) => s.kind), ["unreadable"]);
  const without = mergeState({ document: DOCUMENT, workPath: WORK, base: { [DOCUMENT]: files[DOCUMENT] }, mine: { [DOCUMENT]: state([KARL])[DOCUMENT] }, latest: { [DOCUMENT]: files[DOCUMENT] }, person: "anna", slots });
  assert.ok(without.ok);
  assert.equal(without.files[WORK], null);
});

// What an independent reading of handing in found (journal, 2026-12-22).

/** A store whose connection breaks after a write arrived, until `back` is called. @param {any} store */
function breaking(store) {
  const { read, history, back, write } = store;
  let away = false;
  const gone = (/** @type {any} */ call) => async (/** @type {any[]} */ ...args) => {
    if (away) throw new StoreError("offline");
    return call(...args);
  };
  Object.assign(store, {
    read: gone(read),
    history: gone(history),
    back: gone(back),
    write: gone(async (/** @type {any} */ request) => {
      await write(request);
      away = true;
      throw new StoreError("offline");
    }),
  });
  return () => Object.assign(store, { read, history, back, write });
}
const UND = /** @type {[string, string]} */ ([`<w xml:id="w3" lemma="Karl">`, `<w xml:id="w18" lemma="und">vnd</w> <w xml:id="w3" lemma="Karl">`]);
const offline = (/** @type {any} */ e) => e.kind === "offline";
/** Somebody else writes. @param {any} store @param {[string, string][]} pairs @param {string} by */
const others = (store, pairs, by = "berta") => store.write({ expected: store.head(), files: { [DOCUMENT]: edit(newest(store)[DOCUMENT], pairs) }, message: by, watch: [] });

test("handing in again after a lost answer leaves what others corrected or removed since", async () => {
  for (const change of /** @type {[string, string][]} */ ([[">vnd<", ">und<"], [`<w xml:id="w18" lemma="und">vnd</w> `, ""]])) {
    const store = memoryStore(files);
    const back = breaking(store);
    await assert.rejects(from(store, BASE, state([UND]), "anna"), offline);
    back();
    await others(store, [change]);
    const theirs = newest(store)[DOCUMENT];
    const r = await from(store, BASE, state([UND]), "anna");
    assert.ok(r.done);
    assert.deepEqual([newest(store)[DOCUMENT], r.state.files[DOCUMENT], store.head()], [theirs, theirs, "c2"]);
  }
});

test("a write whose answer was lost and that did arrive is found in the same call", async () => {
  const store = memoryStore(files);
  const { write } = store;
  store.write = async (/** @type {any} */ request) => {
    await write(request);
    store.write = write;
    throw new StoreError("unavailable", "504");
  };
  const r = await from(store, BASE, state([KARL]), "anna");
  assert.ok(r.done);
  assert.deepEqual([store.head(), r.state.commit], ["c1", "c1"]);
  // One that did not arrive is a failure as before.
  store.write = async () => {
    throw new StoreError("unavailable", "504");
  };
  await assert.rejects(from(store, r.state, state([KARL, NIZZA]), "anna"), (/** @type {any} */ e) => e.kind === "unavailable");
});

test("what was changed and taken back after a lost answer holds, on top of what others did meanwhile", async () => {
  const store = memoryStore(files);
  await others(store, [SPRACH]);
  const back = breaking(store);
  await assert.rejects(from(store, BASE, state([UND, KARL]), "anna"), offline);
  back();
  await others(store, [[">hoͤrte<", ">horte<"]]);
  // Anna worked on: the new word is gone again, and another one is corrected.
  const r = await from(store, BASE, state([KARL, NIZZA]), "anna");
  assert.ok(r.done, JSON.stringify(r));
  assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], [SPRACH, KARL, NIZZA, [">hoͤrte<", ">horte<"]]));
});

test("a commit that was overtaken is brought back in by whoever hands in next", async () => {
  for (const next of ["anna", "clara"]) {
    const store = memoryStore(files);
    store.overtake = () => true;
    const back = breaking(store);
    const { write } = store;
    let berta = "";
    store.before = async () => {
      store.before = async () => {};
      // Past the broken connection, which is Anna's.
      const head = store.states.get("c0");
      store.states.set("b1", { ...head, files: state([SPRACH]), parent: "c0", message: "berta" });
      store.jump("b1");
      berta = "b1";
    };
    await assert.rejects(from({ ...store, write }, BASE, state([KARL]), "anna"), offline);
    back();
    assert.equal(berta, "b1");
    assert.equal(newest(store)[DOCUMENT], state([KARL])[DOCUMENT]);
    const r = await from(store, BASE, next === "anna" ? state([KARL]) : state([NIZZA]), next);
    assert.ok(r.done);
    assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], next === "anna" ? [KARL, SPRACH] : [KARL, SPRACH, NIZZA]));
    assert.equal(r.state.files[DOCUMENT], newest(store)[DOCUMENT]);
  }
});

/**
 * Somebody hands in while another commit comes between and the connection
 * breaks, so the commit in between is overwritten and nobody has heard of it.
 * @param {any} store @param {Record<string, string>} between the files that commit writes @param {() => Promise<any>} hand
 */
async function overwritten(store, between, hand) {
  const id = `b${store.states.size}`;
  store.overtake = () => true;
  store.before = async () => {
    store.before = async () => {};
    store.states.set(id, { ...store.states.get(store.head()), files: { ...newest(store), ...between }, parent: store.head(), message: "berta" });
    store.jump(id);
  };
  const back = breaking(store);
  await assert.rejects(hand(), offline);
  back();
  store.overtake = () => false;
  return id;
}
const fresh = (/** @type {any} */ store, paths = Object.keys(files)) => store.read(paths);

test("a commit that was overtaken is brought back in also by who fetched the state after it", async () => {
  for (const next of ["berta", "clara"]) {
    const store = memoryStore(files);
    await overwritten(store, state([SPRACH]), () => from(store, BASE, state([KARL]), "anna"));
    const base = await fresh(store);
    const r = await from(store, base, state([NIZZA], null, base.files), next);
    assert.ok(r.done);
    assert.equal(newest(store)[DOCUMENT], edit(files[DOCUMENT], [KARL, SPRACH, NIZZA]));
    // Later hand-ins do not look at it again.
    const read = store.read;
    /** @type {string[]} */
    const asked = [];
    store.read = async (/** @type {string[]} */ paths, /** @type {any} */ commit) => {
      if (commit) asked.push(commit);
      return read(paths, commit);
    };
    assert.ok((await from(store, r.state, state([[">der<", ">dér<"]], null, /** @type {any} */ (r.state.files)), "clara", { draft: "later" })).done);
    assert.deepEqual(asked, []);
  }
});

test("a repair covers every file of the overtaken commit, also by who works on another document", async () => {
  const REGISTER = "register.xml";
  const OTHER = "other.xml";
  const all = { ...files, [REGISTER]: "<list><a>1</a><b>1</b></list>", [OTHER]: "<text><p>x</p></text>" };
  const own = [...Object.keys(files), REGISTER];
  const second = (/** @type {any} */ store, /** @type {any} */ base) => handIn({ store, base, files: { ...base.files, [OTHER]: "<text><p>y</p></text>" }, document: OTHER, person: "clara", draft: "clara-1", message: "clara", slots });
  for (const old of [true, false]) {
    const store = memoryStore(all);
    const base = await store.read(own);
    const mine = { ...state([KARL]), [REGISTER]: "<list><a>1</a><b>2</b></list>" };
    await overwritten(store, { ...state([SPRACH]), [REGISTER]: "<list><a>2</a><b>1</b></list>" }, () => from(store, base, mine, "anna"));
    // Work that came on top since stays.
    if (old) await others(store, [NIZZA]);
    assert.ok((await second(store, await store.read([OTHER, REGISTER], old ? "c0" : undefined))).done);
    const now = () => [DOCUMENT, REGISTER, OTHER].map((p) => newest(store)[p]);
    const whole = [edit(files[DOCUMENT], [KARL, SPRACH, ...(old ? [NIZZA] : [])]), "<list><a>2</a><b>2</b></list>", "<text><p>y</p></text>"];
    assert.deepEqual(now(), whole);
    // The repeat of the first person is done and changes nothing.
    assert.ok((await from(store, base, mine, "anna")).done);
    assert.deepEqual(now(), whole);
  }
  // Where both changed the same word, all files of the overtaking commit are taken out again and its person decides.
  const store = memoryStore(all);
  const base = await store.read(own);
  const mine = { ...state([KARL]), [REGISTER]: "<list><a>1</a><b>2</b></list>" };
  await overwritten(store, { ...state([[">karl<", ">Carl<"]]), [REGISTER]: "<list><a>2</a><b>1</b></list>" }, () => from(store, base, mine, "anna"));
  assert.ok((await second(store, await store.read([OTHER, REGISTER]))).done);
  assert.deepEqual([newest(store)[DOCUMENT], newest(store)[REGISTER]], [state([[">karl<", ">Carl<"]])[DOCUMENT], "<list><a>2</a><b>1</b></list>"]);
  const r = await from(store, base, mine, "anna");
  assert.ok(!r.done);
  assert.deepEqual(r.stops.map((s) => s.id), ["w3"]);
});

test("a repair that was itself overtaken and taken out again does not count", async () => {
  const store = memoryStore(files);
  await overwritten(store, state([SPRACH]), () => from(store, BASE, state([KARL]), "anna"));
  // While Clara's hand-in repairs it, somebody changes the word she brings back.
  const base = await fresh(store);
  await overwritten(store, { [DOCUMENT]: edit(newest(store)[DOCUMENT], [[">ſprach<", ">spraach<"]]) }, () => from(store, base, state([NIZZA], null, base.files), "clara"));
  const r = await from(store, await fresh(store), state([[">der<", ">dér<"]], null, newest(store)), "dora");
  assert.ok(!r.done, newest(store)[DOCUMENT]);
  assert.deepEqual(r.stops.map((s) => [s.id, s.mine, s.latest]), [["w2", `<w xml:id="w2" lemma="sprechen">sprach</w>`, `<w xml:id="w2" lemma="sprechen">spraach</w>`]]);
});

test("where nothing can bring an overtaken state back every hand-in says so until a person lets it go", async () => {
  const lost = (/** @type {string} */ commit) => (/** @type {any} */ e) => e.kind === "overtaken" && e.detail === commit;
  for (const why of ["later work", "a state gone from the server"]) {
    const store = memoryStore(files);
    const id = await overwritten(store, state([[">karl<", ">Carl<"]]), () => from(store, BASE, state([KARL]), "anna"));
    if (why === "later work") await others(store, [[">Karl<", ">Karol<"]], "clara");
    else store.states.get(store.head()).message = store.states.get(store.head()).message.replace(`"on":"c0"`, `"on":"gone"`);
    const base = await fresh(store);
    const own = state([NIZZA], null, base.files);
    const before = store.head();
    await assert.rejects(from(store, base, own, "berta"), lost(id));
    await assert.rejects(from(store, base, own, "berta", { decisions: { "overtaken|other": "latest" } }), lost(id));
    assert.equal(store.head(), before);
    const r = await from(store, base, own, "berta", { decisions: { [`overtaken|${id}`]: "latest" } });
    assert.ok(r.done);
    assert.equal(newest(store)[DOCUMENT], own[DOCUMENT]);
    // Nobody is asked a second time, whatever state they come from.
    assert.ok((await from(store, base, state([SPRACH], null, base.files), "clara")).done);
    if (why === "later work") assert.ok((await from(store, await store.read(Object.keys(files), id), state([[">karl<", ">Carl<"], [">der<", ">dér<"]]), "dora")).done);
  }
});

test("a line in a message that is no hand-in of this module is passed over", async () => {
  const store = memoryStore(files);
  for (const line of ["{", "{}", `{"kind":"own","name":"a","sum":"b","on":"c","document":"d","work":"","paths":"e"}`, `{"kind":"own","name":"a","sum":"b","on":"c","document":"d","work":"","paths":[1]}`]) await others(store, [[/** @type {any} */ (/>Nizza\d*</.exec(newest(store)[DOCUMENT]))[0], `>Nizza${store.states.size}<`]], `x\n\nteiCrafter-Hand-In: ${line}`);
  assert.ok((await from(store, BASE, state([KARL]), "anna")).done);
});

test("what an earlier version of a draft shares with others is shown without a choice, since a decision would not reach it", async () => {
  const store = memoryStore(files);
  await others(store, [[`<w xml:id="w3" lemma="Karl">karl</w>`, `<w xml:id="w3" lemma="Karl">ka</w> <w xml:id="w18">rl</w>`], [">Nizza</w>", ">Nizze</w>"]]);
  const first = await from(store, BASE, state([KARL, NIZZA]), "anna");
  assert.ok(!first.done);
  const decisions = Object.fromEntries(first.stops.map((s) => [s.key, /** @type {const} */ ("mine")]));
  const back = breaking(store);
  await assert.rejects(from(store, BASE, state([KARL, NIZZA]), "anna", { decisions }), offline);
  back();
  const r = await from(store, BASE, state([KARL, NIZZA, SPRACH]), "anna", { decisions });
  assert.ok(!r.done);
  assert.deepEqual(r.stops.map((s) => [s.id, s.choice]), [["w3", false], ["w13", false]]);
});

test("a hand-in others took out again tells nothing of its identifiers", async () => {
  const store = memoryStore(files);
  await others(store, [[`<w xml:id="w13"`, `<w xml:id="w18" lemma="x">x</w> <w xml:id="w13"`]]);
  const theirs = { [DOCUMENT]: edit(newest(store)[DOCUMENT], [[">karl<", ">Carl<"]]) };
  await overwritten(store, theirs, () => from(store, BASE, state([UND, KARL]), "anna"));
  await store.write({ expected: store.head(), files: theirs, message: "berta puts it back", watch: [] });
  const r = await from(store, BASE, state([UND, KARL]), "anna");
  assert.ok(r.done);
  assert.deepEqual([r.renamed, r.state.files[DOCUMENT]], [{}, theirs[DOCUMENT]]);
});

test("a commit overtaken at every attempt ends in an error that names what is missing, and never in an endless loop", async () => {
  const store = memoryStore(files);
  store.overtake = () => true;
  let n = 0;
  store.before = async () => {
    const { before } = store;
    store.before = async () => {};
    await others(store, [[/** @type {any} */ (/>Nizza\d*</.exec(newest(store)[DOCUMENT]))[0], `>Nizza${++n}<`]]);
    store.before = before;
  };
  await assert.rejects(from(store, BASE, state([KARL]), "anna"), (/** @type {any} */ e) => e.kind === "overtaken" && store.states.has(e.detail));
  assert.ok(n <= 12, String(n));
});

test("a stop of the work file is decided like any other", async () => {
  const store = memoryStore(files);
  const work = /** @type {any} */ (readWork(files[WORK], DOCUMENT).work);
  const said = (/** @type {string} */ x) => ({ ...files, [WORK]: writeWork({ ...work, notes: [{ id: "n1", from: "w3", to: "w3", text: x, by: "anna", at: "", state: "open" }] }) });
  await from(store, BASE, said("theirs"), "berta");
  const r = await from(store, BASE, said("mine"), "anna");
  assert.ok(!r.done);
  const done = await from(store, r.base, r.files, "anna", { decisions: { [r.stops[0].key]: "mine" } });
  assert.ok(done.done);
  assert.equal(readWork(newest(store)[WORK], DOCUMENT).work?.notes[0].text, "mine");
});

test("what is typed while a hand-in runs goes on top of its answer, also into a word that got another identifier", async () => {
  const store = memoryStore(files);
  await others(store, [[`<w xml:id="w13"`, `<w xml:id="w18" lemma="x">x</w> <w xml:id="w13"`]]);
  const sent = state([UND]);
  const r = await from(store, BASE, sent, "anna");
  assert.ok(r.done);
  assert.deepEqual(r.renamed, { w18: "w19" });
  const now = { ...sent, [DOCUMENT]: edit(sent[DOCUMENT], [[">vnd<", ">und<"], KARL]) };
  const on = carryOn({ document: DOCUMENT, workPath: WORK, sent, now, state: r.state, renamed: r.renamed, slots });
  assert.ok(on.ok, JSON.stringify(on));
  assert.equal(on.files[DOCUMENT], edit(/** @type {string} */ (r.state.files[DOCUMENT]), [[">vnd<", ">und<"], KARL]));
});

test("what is typed during a hand-in under the identifier it gave to something else gets one of its own", async () => {
  const store = memoryStore(files);
  await others(store, [[`<w xml:id="w13"`, `<w xml:id="w18" lemma="x">x</w> <w xml:id="w13"`]]);
  const sent = state([UND]);
  const r = await from(store, BASE, sent, "anna");
  assert.ok(r.done);
  const work = /** @type {any} */ (readWork(files[WORK], DOCUMENT).work);
  const note = (/** @type {string} */ id, /** @type {string} */ at) => ({ id, from: at, to: at, text: id, by: "anna", at: "", state: "open" });
  const der = `<w xml:id="w4" lemma="der">`;
  const now = { ...sent, [DOCUMENT]: edit(sent[DOCUMENT], [[der, `<w xml:id="w19" lemma="zwo">zwo</w> ${der}`]]), [WORK]: writeWork({ ...work, notes: [note("on vnd", "w18"), note("on zwo", "w19")] }) };
  const on = carryOn({ document: DOCUMENT, workPath: WORK, sent, now, state: r.state, renamed: r.renamed, slots });
  assert.ok(on.ok, JSON.stringify(on));
  assert.equal(on.files[DOCUMENT], edit(/** @type {string} */ (r.state.files[DOCUMENT]), [[der, `<w xml:id="w20" lemma="zwo">zwo</w> ${der}`]]));
  assert.deepEqual(readWork(/** @type {string} */ (on.files[WORK]), DOCUMENT).work?.notes.map((n) => [n.text, n.from, n.to]), [["on vnd", "w19", "w19"], ["on zwo", "w20", "w20"]]);
  assert.deepEqual(on.renamed, { w19: "w20" });
});

test("a second comment written during a hand-in that moved the first one stays beside it", async () => {
  const comment = (/** @type {any} */ f, /** @type {number} */ n, /** @type {string} */ word) => ({
    ...f,
    [DOCUMENT]: edit(f[DOCUMENT], [[`>${word}<`, `><anchor xml:id="start_${n}"/>${word}<anchor xml:id="end_${n}"/><`]]),
    [APPARATUS]: edit(f[APPARATUS], [["<listApp>", `<listApp>\n      <app from="#start_${n}" to="#end_${n}" type="textual"><note xml:lang="de">on ${word}</note></app>`]]),
  });
  const store = memoryStore(files);
  await from(store, BASE, comment(files, 7, "Nizza"), "berta");
  const sent = comment(files, 7, "karl");
  const r = await from(store, BASE, sent, "anna");
  assert.ok(r.done);
  const on = carryOn({ document: DOCUMENT, workPath: WORK, sent, now: comment(sent, 8, "ſprach"), state: r.state, renamed: r.renamed, slots });
  assert.ok(on.ok, JSON.stringify(on));
  for (const word of ["Nizza", "karl", "ſprach"]) {
    const start = new RegExp(`from="#(start_\\d+)"[^>]*><note[^>]*>on ${word}<`).exec(String(on.files[APPARATUS]))?.[1];
    assert.ok(on.files[DOCUMENT]?.includes(`<anchor xml:id="${start}"/>${word}<`), word);
  }
});

test("a note whose passage was decided keeps it, whatever happened to its words", () => {
  const work = /** @type {any} */ (readWork(files[WORK], DOCUMENT).work);
  const noted = (/** @type {any} */ f, /** @type {string} */ from, /** @type {string} */ to) => ({ ...f, [WORK]: writeWork({ ...work, notes: [{ id: "n1", from, to, text: "x", by: "anna", at: "", state: "open" }] }) });
  // The others split the word and mean its first part alone.
  const split = state([[`<w xml:id="w3" lemma="Karl">karl</w>`, `<w xml:id="w3" lemma="Karl">ka</w> <w xml:id="w18">rl</w>`]]);
  const run = (/** @type {any} */ decisions) => mergeState({ document: DOCUMENT, workPath: WORK, base: noted(files, "w3", "w4"), mine: noted(files, "w2", "w3"), latest: noted(split, "w3", "w3"), person: "", slots, decisions });
  const r = run({});
  assert.ok(!r.ok);
  assert.deepEqual(r.stops.map((s) => /** @type {any} */ (s).field), ["from to"]);
  for (const [side, place] of /** @type {[string, string[]][]} */ ([["latest", ["w3", "w3"]], ["mine", ["w2", "w18"]]])) {
    const done = run({ [r.stops[0].key]: side });
    assert.ok(done.ok);
    assert.deepEqual(readWork(/** @type {string} */ (done.files[WORK]), DOCUMENT).work?.notes.map((n) => [n.from, n.to]), [place]);
  }
});

test("a hand-in without the identifier of its draft is refused, since it could not be found again", async () => {
  await assert.rejects(from(memoryStore(files), BASE, state([KARL]), "anna", { draft: undefined }), TypeError);
});
