// O(edit) delta protocol and backward-compatible requests in check-worker.js.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges, checkText, handleRequest } from "../../docs/core/js/check-worker.js";
import { createChecks } from "../../docs/core/js/checks.js";
import { createDocumentList } from "../../docs/core/js/docs.js";
import { openSpotsField } from "../../docs/core/js/spots.js";
import { sameDoc } from "../../docs/core/js/ui.js";
import { ChangeSet, EditorState, Text } from "../../docs/core/vendor/codemirror/codemirror.js";

/** @param {ChangeSet} changeSet */
function toTuples(changeSet) {
  /** @type {[number, number, string][]} */
  const out = [];
  changeSet.iterChanges((fromA, toA, _fromB, _toB, inserted) => out.push([fromA, toA, inserted.toString()]));
  return out;
}

test("applyChanges matches CodeMirror ChangeSet.apply on single and multi-hunk edits", () => {
  const initial = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>Alpha Beta Gamma</p></body></text></TEI>';
  const doc = Text.of([initial]);
  const cs = ChangeSet.of(
    [
      { from: initial.indexOf("Alpha"), to: initial.indexOf("Alpha") + 5, insert: "One" },
      { from: initial.indexOf("Gamma"), to: initial.indexOf("Gamma") + 5, insert: "Three!" },
    ],
    doc.length,
  );
  assert.equal(applyChanges(initial, toTuples(cs)), cs.apply(doc).toString());
});

test("check-worker open/edit/check delta protocol tracks document edits, conflicts, references and stale version", async () => {
  const base = [
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    '  <teiHeader><fileDesc><titleStmt><title>Test</title></titleStmt></fileDesc><revisionDesc status="approved"/></teiHeader>',
    '  <text><body><p>Hello world</p></body></text>',
    "</TEI>",
  ].join("\n");

  const opened = await handleRequest({ id: 1, kind: "open", version: 1, text: base, check: true });
  assert.equal(opened.state, "ok");
  assert.equal(opened.facts.title, "Test");
  assert.equal(opened.scopeStatus, "approved");
  assert.deepEqual(opened.conflicts, []);
  assert.deepEqual(opened.references, []);

  // Apply an edit that introduces an XML syntax error, without resending the full text.
  const at = base.indexOf("Hello");
  const applied = await handleRequest({ id: 2, kind: "edit", fromVersion: 1, version: 2, changes: [[at, at + 5, "<broken"]] });
  assert.equal(applied, true);
  const broken = await handleRequest({ id: 3, kind: "check", version: 2 });
  assert.equal(broken.state, "error");

  // Stale version check signals caller to resync via open.
  const stale = await handleRequest({ id: 4, kind: "check", version: 99 });
  assert.deepEqual(stale, { stale: true });
  const badFrom = await handleRequest({ id: 5, kind: "edit", fromVersion: 99, version: 100, changes: [] });
  assert.equal(badFrom, false);

  // Fix the syntax error and introduce a broken reference.
  const fixed = await handleRequest({ id: 6, kind: "edit", fromVersion: 2, version: 3, changes: [[at, at + 7, '<persName resp="#missing">Hi</persName>']] });
  assert.equal(fixed, true);
  const refCheck = await handleRequest({ id: 7, kind: "check", version: 3 });
  assert.equal(refCheck.state, "ok");
  assert.equal(refCheck.references.length, 1);
  assert.equal(refCheck.references[0].severity, "error");

  // Git conflict markers are detected off the main thread.
  const conflictEdit = await handleRequest({ id: 8, kind: "edit", fromVersion: 3, version: 4, changes: [[0, 0, "<<<<<<< HEAD\n=======\n>>>>>>> other\n"]] });
  assert.equal(conflictEdit, true);
  const conflictCheck = await handleRequest({ id: 9, kind: "check", version: 4 });
  assert.equal(conflictCheck.state, "conflicts");
  assert.equal(conflictCheck.conflicts.length, 3);

  // Direct backward-compatible { kind: "wellformed", text } still works unchanged.
  const direct = await handleRequest({ id: 10, kind: "wellformed", text: "<r><a/></r>" });
  assert.equal(direct.state, "ok");
});

/** Minimal DOM element stub for exercising createChecks and createDocumentList in Node. */
function fakeElement(tag = "div") {
  /** @type {any[]} */
  const children = [];
  /** @type {Record<string, string>} */
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    dataset: /** @type {Record<string, string>} */ ({}),
    textContent: "",
    value: "",
    hidden: false,
    disabled: false,
    open: false,
    className: "",
    children,
    setAttribute(/** @type {string} */ name, /** @type {string} */ value) {
      attrs[name] = value;
    },
    getAttribute(/** @type {string} */ name) {
      return attrs[name] ?? null;
    },
    removeAttribute(/** @type {string} */ name) {
      delete attrs[name];
    },
    toggleAttribute(/** @type {string} */ name, /** @type {boolean} */ force) {
      if (force) attrs[name] = "";
      else delete attrs[name];
    },
    addEventListener() {},
    querySelector() {
      return fakeElement("use");
    },
    replaceChildren(...nodes) {
      children.splice(0, children.length, ...nodes);
    },
    append(...nodes) {
      children.push(...nodes);
    },
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
    },
    focus() {},
    select() {},
    click() {},
  };
  return el;
}

/** Runs `fn` with minimal global document/window stubs and restores them afterwards. @param {(get: (id: string) => any) => Promise<void> | void} fn */
async function withFakeDom(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;
  const timers = new Set();
  const byId = new Map();
  const get = (/** @type {string} */ id) => {
    if (!byId.has(id)) byId.set(id, fakeElement());
    return byId.get(id);
  };
  const trackedSetTimeout = (/** @type {any} */ cb, /** @type {number} */ ms) => {
    const id = prevSetTimeout(() => {
      timers.delete(id);
      cb();
    }, ms);
    timers.add(id);
    return id;
  };
  const trackedClearTimeout = (/** @type {any} */ id) => {
    timers.delete(id);
    prevClearTimeout(id);
  };
  /** @type {any} */ (globalThis).document = {
    getElementById: get,
    createElement: (/** @type {string} */ tag) => fakeElement(tag),
    createElementNS: (_ns, /** @type {string} */ tag) => fakeElement(tag),
  };
  /** @type {any} */ (globalThis).window = { setTimeout: trackedSetTimeout, clearTimeout: trackedClearTimeout };
  /** @type {any} */ (globalThis).setTimeout = trackedSetTimeout;
  /** @type {any} */ (globalThis).clearTimeout = trackedClearTimeout;
  try {
    await fn(get);
    await new Promise((r) => prevSetTimeout(r, 0));
  } finally {
    for (const id of timers) prevClearTimeout(id);
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
    if (prevDoc === undefined) delete /** @type {any} */ (globalThis).document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete /** @type {any} */ (globalThis).window;
    else globalThis.window = prevWin;
  }
}

test("createChecks clears cached null promises in asking and askingSpots so undoing back to a doc re-checks it", async () => {
  await withFakeDom(async () => {
    const docA = Text.of(['<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>Alpha</p></body></text></TEI>']);
    const docB = Text.of(['<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>Beta</p></body></text></TEI>']);
    let state = EditorState.create({ doc: docA, extensions: [openSpotsField] });
    const editor = /** @type {any} */ ({
      get state() {
        return state;
      },
      get text() {
        return state.doc.toString();
      },
      dispatch(/** @type {any} */ spec) {
        state = state.update(spec).state;
      },
      setProblems() {},
      jumpTo() {},
    });

    /** @type {((v: any) => void)[]} */
    const parserResolvers = [];
    /** @type {((v: any) => void)[]} */
    const patternResolvers = [];
    let parserCalls = 0;
    let patternCalls = 0;
    const parser = /** @type {any} */ ({
      request(/** @type {any} */ msg) {
        if (msg.kind === "edit") return Promise.resolve({ ok: true, value: true });
        parserCalls++;
        return new Promise((resolve) => parserResolvers.push(resolve));
      },
    });
    const patterns = /** @type {any} */ ({
      request(/** @type {any} */ msg) {
        if (msg.kind === "edit") return Promise.resolve({ ok: true, value: true });
        patternCalls++;
        return new Promise((resolve) => patternResolvers.push(resolve));
      },
    });

    const checks = createChecks({
      editor,
      parser,
      patterns,
      validator: /** @type {any} */ ({}),
      schemaReady: Promise.resolve({ label: "TEI", url: "", text: "", fallback: false, skipped: [] }),
      limits: { wellFormed: 5000, patterns: 2000, validation: 5000 },
      registry: { data: [], openWork: [{ key: "k", label: "K", find: () => [] }] },
      rules: {},
      opened: () => 1,
      status: { showMessages() {} },
      after: { updateDocState() {}, updateViewSwitch() {}, showMeta() {}, showFacts() {} },
    });

    checks.opening("", "ok", "");

    // Start check on docA, then edit to docB before workers respond with { stale: true }.
    const firstRun = checks.check();
    assert.equal(parserCalls, 1);
    assert.equal(patternCalls, 1);

    state = state.update({ changes: { from: 0, to: state.doc.length, insert: docB.toString() } }).state;
    parserResolvers.shift()?.({ ok: true, value: { stale: true } });
    patternResolvers.shift()?.({ ok: true, value: { stale: true } });
    await firstRun;

    // Undo back to docA before any check ran on docB.
    state = state.update({ changes: { from: 0, to: state.doc.length, insert: docA.toString() } }).state;
    const secondRun = checks.check();
    assert.equal(parserCalls, 2, "askParser must re-request after cached null");
    assert.equal(patternCalls, 2, "checkSpots must re-request after cached null");

    parserResolvers.shift()?.({
      ok: true,
      value: { state: "ok", facts: { title: "T", idnos: {}, pageCount: 0, status: "" }, scopeStatus: "", conflicts: [], references: [] },
    });
    patternResolvers.shift()?.({ ok: true, value: [] });
    await secondRun;

    assert.equal(checks.wellFormedNow(), true);
    assert.equal(checks.spotState(), "ok");
  });
});

test("createDocumentList.remember compares Text snapshots via .eq() as well as plain strings", async () => {
  await withFakeDom(async (get) => {
    const list = createDocumentList({
      index: null,
      collections: [],
      current: () => ({ path: "", open: 0, status: null, ready: false }),
      choose() {},
      titleParts: (title) => ({ title, shelfmark: "" }),
    });
    list.showFolder(
      [{ key: "k", label: "K", description: "", documents: [{ path: "folder:1/a.xml", objectId: "a", title: "A", pages: 1, open: 5, status: "draft" }] }],
      "",
    );
    const t1 = Text.of(["<TEI><p>Same</p></TEI>"]);
    const t2 = Text.of(["<TEI><p>Same</p></TEI>"]);
    const t3 = Text.of(["<TEI><p>Changed</p></TEI>"]);
    assert.notEqual(t1, t2);

    // Remembering open then status with distinct but equal Text instances keeps both fields.
    list.remember("folder:1/a.xml", /** @type {any} */ (t1), { open: 2 });
    list.remember("folder:1/a.xml", /** @type {any} */ (t2), { status: "draft" });
    get("docs-dialog").open = true;
    list.showFolder(
      [{ key: "k", label: "K", description: "", documents: [{ path: "folder:1/a.xml", objectId: "a", title: "A", pages: 1, open: 5, status: "draft" }] }],
      "",
    );
    const rendered1 = JSON.stringify(get("docs-list").children);
    assert.match(rendered1, /"textContent":"2"/, "open count from first Text snapshot must be retained when second equal Text updates status");

    // A genuinely different Text replaces the earlier remembered answer.
    list.remember("folder:1/a.xml", /** @type {any} */ (t3), { status: "approved" });
    list.showFolder(
      [{ key: "k", label: "K", description: "", documents: [{ path: "folder:1/a.xml", objectId: "a", title: "A", pages: 1, open: 5, status: "draft" }] }],
      "",
    );
    const rendered2 = JSON.stringify(get("docs-list").children);
    assert.match(rendered2, /"state":"approved"/);
    assert.doesNotMatch(rendered2, /"textContent":"2"/);

    // Plain strings continue to work identically.
    list.remember("folder:1/a.xml", "<TEI/>", { open: 3 });
    list.remember("folder:1/a.xml", "<TEI/>", { status: "draft" });
    list.showFolder(
      [{ key: "k", label: "K", description: "", documents: [{ path: "folder:1/a.xml", objectId: "a", title: "A", pages: 1, open: 5, status: "draft" }] }],
      "",
    );
    assert.match(JSON.stringify(get("docs-list").children), /"textContent":"3"/);
  });
});

test("sameDoc memoizes Text.eq symmetrically per pair and handles null or non-object inputs safely", () => {
  const a = Text.of(["<TEI><p>Hello</p></TEI>"]);
  const b = Text.of(["<TEI><p>Hello</p></TEI>"]);
  const c = Text.of(["<TEI><p>World</p></TEI>"]);
  let calls = 0;
  const origA = a.eq.bind(a);
  const origB = b.eq.bind(b);
  /** @type {any} */ (a).eq = (/** @type {any} */ other) => {
    calls++;
    return origA(other);
  };
  /** @type {any} */ (b).eq = (/** @type {any} */ other) => {
    calls++;
    return origB(other);
  };
  assert.equal(sameDoc(a, a), true);
  assert.equal(calls, 0);
  assert.equal(sameDoc(a, b), true);
  assert.equal(calls, 1);
  assert.equal(sameDoc(a, b), true);
  assert.equal(sameDoc(b, a), true);
  assert.equal(calls, 1, "symmetric cache hits avoid re-running Text.eq()");
  assert.equal(sameDoc(a, c), false);
  assert.equal(sameDoc(c, a), false);
  assert.equal(calls, 2);
  assert.equal(sameDoc(a, null), false);
  assert.equal(sameDoc(null, null), true);
  assert.equal(sameDoc("abc", "abc"), true);
  assert.equal(sameDoc("abc", "def"), false);
  assert.equal(sameDoc(a, "abc"), false);
});

test("TC-SAV-04 an opened document whose check ended without a result is asked about once more, so a fault typed since is new", async () => {
  await withFakeDom(async () => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
    const at = (/** @type {string} */ id) => ({ keys: [JSON.stringify([id])], message: id, line: 1, column: 1, severity: "error" });
    const ok = (/** @type {string[]} */ ids) => ({ state: "ok", facts: { title: "T", idnos: {}, pageCount: 0, status: "" }, scopeStatus: "", conflicts: [], references: ids.map(at) });
    let state = EditorState.create({ doc: "<TEI/>", extensions: [openSpotsField] });
    let first = true;
    /** @type {string[]} */
    const again = [];
    const checks = createChecks({
      editor: /** @type {any} */ ({ get state() { return state; }, get text() { return state.doc.toString(); }, docText: () => state.doc.toString(), dispatch() {}, setProblems() {} }),
      parser: /** @type {any} */ ({
        async request(/** @type {any} */ m) {
          if (m.kind === "wellformed") return again.push(m.text), { ok: true, value: ok(["alt"]) };
          if (m.kind === "edit") return { ok: true, value: true };
          if (!first) return { ok: true, value: ok(["alt", "neu"]) };
          first = false;
          return { ok: false, cause: "timeout", detail: "", limit: 1, step: "" };
        },
      }),
      patterns: /** @type {any} */ ({}),
      validator: /** @type {any} */ ({}),
      schemaReady: Promise.resolve({ label: "TEI", url: "", text: "", fallback: false, skipped: [] }),
      limits: { wellFormed: 5000, patterns: 2000, validation: 5000 },
      registry: { data: [], openWork: [] },
      rules: {},
      opened: () => 1,
      status: /** @type {any} */ ({ showMessages() {}, mark: () => 0, refusalStands: () => false }),
      after: { updateDocState() {}, updateViewSwitch() {}, showMeta() {}, showFacts() {} },
    });
    checks.opening("");
    await checks.check();
    const tr = state.update({ changes: { from: 4, insert: " n='1'" } });
    state = tr.state;
    checks.onEdit(tr.changes);
    await checks.check();
    await pause();
    assert.deepEqual(again, ["<TEI/>"]);
    assert.deepEqual(checks.labelledReferences().map((f) => [f.message.split(" ")[0], f.inherited]), [["neu", false], ["alt", true]]);
  });
});

test("TC-VAL-08 findings wait for their places in the manuscript, stand with the line of the file while and where the worker gives none, and leave a later report alone", async () => {
  await withFakeDom(async () => {
    const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let state = EditorState.create({ doc: '<TEI><text><body><p corresp="#nichts">Alpha</p></body></text></TEI>', extensions: [openSpotsField] });
    /** @type {{ kind: string, points?: any[], places?: boolean, answer: (value: any) => void, fail: () => void }[]} */
    const asked = [];
    /** @type {{ place?: string }[][]} */
    const lists = [];
    let mark = 0;
    let refusal = false;
    /** @type {{ message: string, line: number, column: number }[]} */
    let beside = [];
    const verdict = { state: "ok", facts: { title: "T", idnos: {}, pageCount: 0, status: "" }, scopeStatus: "", conflicts: [], references: [{ keys: ["zeiger"], message: "Zeiger", line: 1, column: 24, severity: "error" }] };
    const make = (/** @type {any} */ manuscript) =>
      createChecks({
        editor: /** @type {any} */ ({
          get state() {
            return state;
          },
          dispatch() {},
          setProblems() {},
        }),
        parser: /** @type {any} */ ({
          request: (/** @type {any} */ m) =>
            m.kind === "edit" || m.check || m.kind === "check"
              ? Promise.resolve({ ok: true, value: m.kind === "edit" ? true : verdict })
              : new Promise((resolve) => asked.push({ ...m, answer: (value) => resolve({ ok: true, value }), fail: () => resolve({ ok: false, cause: "timeout", detail: "", limit: 1, step: "" }) })),
        }),
        patterns: /** @type {any} */ ({}),
        validator: /** @type {any} */ ({}),
        schemaReady: Promise.resolve({ label: "TEI", url: "", text: "", fallback: false, skipped: [] }),
        limits: { wellFormed: 5000, patterns: 2000, validation: 5000 },
        registry: { data: [], openWork: [] },
        rules: {},
        opened: () => 1,
        status: { showMessages: (items) => (mark++, lists.push(items)), mark: () => mark, refusalStands: () => refusal },
        companions: /** @type {any} */ ({ key: () => "", problems: () => beside }),
        after: { updateDocState() {}, updateViewSwitch() {}, showMeta() {}, showFacts() {} },
        manuscript,
      });
    const edit = (/** @type {ReturnType<typeof make>} */ checks) => {
      const tr = state.update({ changes: { from: state.doc.toString().indexOf("</p>"), insert: "x" } });
      state = tr.state;
      checks.onEdit(tr.changes);
    };

    // Without the slot the list stands at once and no place is asked for.
    let checks = make(null);
    checks.opening("");
    await checks.check();
    assert.equal(lists.length, 1);
    assert.ok(!("place" in lists[0][0]));
    assert.equal(asked.length, 0);
    assert.deepEqual(await checks.places([{ line: 1, column: 24 }]), [""]);

    checks = make({ lineBreak: "lb" });
    checks.opening("");
    lists.length = 0;
    await checks.check();
    assert.deepEqual(asked[0].points, [{ line: 1, column: 24 }]);
    assert.equal(lists.length, 0, "the list waits for the places");
    asked[0].answer(["fol. 1r, Z. 1"]);
    await pause(0);
    assert.deepEqual(lists.map((l) => l[0].place), ["fol. 1r, Z. 1"]);
    // The same text is not asked for again.
    await checks.check();
    assert.equal(asked.length, 1);
    assert.equal(lists.at(-1)?.[0].place, "fol. 1r, Z. 1");

    // A worker that lost its copy is given the text again, once.
    edit(checks);
    await checks.check();
    asked[1].answer({ stale: true });
    await pause(0);
    assert.deepEqual([asked[1].kind, asked[2].kind, asked[2].places], ["places", "open", true]);
    asked[2].answer(["fol. 1r, Z. 2"]);
    await pause(0);
    assert.equal(lists.at(-1)?.[0].place, "fol. 1r, Z. 2");

    // A slow answer: the lines of the file first, then the places.
    edit(checks);
    lists.length = 0;
    await checks.check();
    await pause(450);
    assert.deepEqual(lists.map((l) => l[0].place), [""]);
    asked[3].answer(["fol. 1r, Z. 3"]);
    await pause(0);
    assert.deepEqual(lists.map((l) => l[0].place), ["", "fol. 1r, Z. 3"]);

    // A request that ends without an answer leaves the lines of the file.
    edit(checks);
    lists.length = 0;
    await checks.check();
    asked[4].fail();
    await pause(0);
    assert.deepEqual(lists.map((l) => l[0].place), [""]);
    assert.equal(asked.length, 5);

    // A report written while the places are asked for, such as that of a save, stays.
    edit(checks);
    lists.length = 0;
    await checks.check();
    mark++;
    asked[5].answer(["fol. 1r, Z. 4"]);
    await pause(0);
    assert.deepEqual(lists, []);

    // A list that waits does not appear once a later check of the same text finds nothing while a refusal stands, as where the entry of an anchor came back in a companion.
    verdict.references = [];
    beside = [{ message: "Anker", line: 1, column: 24 }];
    refusal = true;
    edit(checks);
    await checks.check();
    beside = [];
    await checks.check();
    asked[6].answer(["fol. 1r, Z. 5"]);
    await pause(0);
    assert.deepEqual(lists, []);
  });
});

test("TC-VAL-01 the check says that a text is well-formed before it reads its references, and says nothing first of one that is not", async () => {
  const text = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p facs="#z">A</p></body></text></TEI>';
  /** @type {any[]} */
  const first = [];
  const whole = await checkText(text, {}, (part) => first.push(part));
  assert.equal(whole.state, "ok");
  assert.deepEqual(first, [{ state: "ok" }]);
  for (const broken of [text.replace("</p>", ""), `<<<<<<< a\n${text}\n=======\n>>>>>>> b`]) await checkText(broken, {}, () => assert.fail("a malformed text was called well-formed"));
});

test("TC-EDT-05 verdict settles once the text is known to be well-formed, while the check still waits for the references, and waits for the whole answer otherwise", async () => {
  await withFakeDom(async () => {
    let state = EditorState.create({ doc: "<TEI><p>Alpha</p></TEI>", extensions: [openSpotsField] });
    const editor = /** @type {any} */ ({
      get state() {
        return state;
      },
      get text() {
        return state.doc.toString();
      },
      dispatch() {},
      setProblems() {},
    });
    /** @type {{ part: (value: any) => void, answer: (value: any) => void }[]} */
    const asked = [];
    const parser = /** @type {any} */ ({
      request: (/** @type {any} */ msg, /** @type {any} */ { part }) => (msg.kind === "edit" ? Promise.resolve({ ok: true, value: true }) : new Promise((answer) => asked.push({ part, answer }))),
    });
    const checks = createChecks({
      editor, parser, patterns: /** @type {any} */ ({}), validator: /** @type {any} */ ({}),
      schemaReady: Promise.resolve({ label: "TEI", url: "", text: "", fallback: false, skipped: [] }),
      limits: { wellFormed: 5000, patterns: 2000, validation: 5000 },
      registry: { data: [], openWork: [] }, rules: {}, opened: () => 1,
      status: { showMessages() {} },
      after: { updateDocState() {}, updateViewSwitch() {}, showMeta() {}, showFacts() {} },
    });
    checks.opening("", "ok", "");
    const known = checks.verdict();
    asked[0].part({ state: "ok" });
    await known;
    assert.equal(checks.wellFormedNow(), true);
    assert.equal(checks.parsed, null, "the whole answer has not come");
    asked[0].answer({ ok: true, value: { state: "ok", facts: { title: "", idnos: {}, pageCount: 0, status: "" }, conflicts: [], references: [] } });
    await checks.check();
    assert.equal(checks.parsed?.state, "ok");

    // The first part about a text that has changed meanwhile says nothing about the present one.
    const edit = state.update({ changes: { from: 8, insert: "x" } });
    state = edit.state;
    checks.onEdit(edit.changes);
    const second = checks.verdict();
    const more = state.update({ changes: { from: 8, insert: "<" } });
    state = more.state;
    checks.onEdit(more.changes);
    asked[1].part({ state: "ok" });
    asked[1].answer({ ok: true, value: { state: "ok", facts: { title: "", idnos: {}, pageCount: 0, status: "" }, conflicts: [], references: [] } });
    await second;
    assert.notEqual(checks.wellFormedNow(), true);
    const third = checks.verdict();
    asked[2].answer({ ok: true, value: { state: "error", conflicts: [], error: { message: "m", line: 1, column: 1 } } });
    await third;
    assert.equal(checks.wellFormedNow(), false);
  });
});

test("TC-EDT-25 the comments are read from the worker copy and the file kept beside it, and a lost copy says so", async () => {
  const slot = { in: "standOff", container: "listApp", entry: "app", from: "from", to: "to", anchor: "anchor", type: "type", types: [], ids: { start: "start_{key}", end: "end_{key}" }, texts: [{ label: "Deutsch", element: "note", attributes: { "xml:lang": "de" } }] };
  const text = '<TEI><p><anchor xml:id="start_a"/>Garten<anchor xml:id="end_a"/></p></TEI>';
  const entries = '<standOff><listApp><app from="#start_a" to="#end_a" type="x"><note xml:lang="de">Beet</note></app></listApp></standOff>';
  await handleRequest({ id: 1, kind: "open", version: 1, text });
  await handleRequest({ id: 2, kind: "entries", entries });
  await handleRequest({ id: 3, kind: "edit", fromVersion: 1, version: 2, changes: [[text.indexOf("Garten"), text.indexOf("Garten"), "Im "]] });
  const ask = { kind: "comments", version: 2, kept: true, request: { slot, missing: "", words: null } };
  const expected = await handleRequest({ id: 4, kind: "comments", request: { slot, text: text.replace("Garten", "Im Garten"), entries } });
  assert.equal(expected.items.length, 1);
  assert.deepEqual(await handleRequest({ id: 5, ...ask }), expected);
  assert.deepEqual(await handleRequest({ id: 6, ...ask, version: 3 }), { stale: true });
  assert.equal((await handleRequest({ id: 7, ...ask, kept: false, request: { ...ask.request, missing: "Keine Datei." } })).problem, "Keine Datei.");
});
