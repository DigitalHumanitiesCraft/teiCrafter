// O(edit) delta protocol and backward-compatible requests in check-worker.js.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges, handleRequest } from "../../docs/core/js/check-worker.js";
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
