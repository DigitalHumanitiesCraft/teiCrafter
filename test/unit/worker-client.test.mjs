// The client every worker of the editor is reached through (TC-VAL-04,
// TC-SAV-07): one request at a time, each with a time limit, and a worker
// that exceeds it or fails is ended and replaced, its request answered as not
// checked with the cause. The workers here are stand-ins with the interface of
// a Worker, since the behaviour under test is the client's.

import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorkerClient } from "../../docs/core/js/lib/worker-client.js";

/** A stand-in with the interface of a Worker; `onMessage` decides what it does with a request. */
class StandIn {
  /** @param {(worker: StandIn, message: any) => void} onMessage */
  constructor(onMessage) {
    this.onMessage = onMessage;
    /** @type {any[]} */
    this.received = [];
    this.terminated = false;
    /** @type {Record<string, ((event: any) => void)[]>} */
    this.listeners = {};
  }
  /** @param {string} type @param {(event: any) => void} listener */
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  /** @param {any} message */
  postMessage(message) {
    this.received.push(message);
    this.onMessage(this, message);
  }
  terminate() {
    this.terminated = true;
  }
  /** What the worker sends to the page. @param {any} data */
  answer(data) {
    for (const l of this.listeners.message ?? []) l({ data });
  }
  /** An error event, as a worker fires it for an uncaught error or a script that does not load. @param {string} message */
  fail(message) {
    for (const l of this.listeners.error ?? []) l({ message, preventDefault() {} });
  }
}

/** A client over stand-ins, with the list of the workers it started. @param {(worker: StandIn, message: any) => void} onMessage */
function clientOver(onMessage) {
  /** @type {StandIn[]} */
  const workers = [];
  const client = createWorkerClient(() => {
    const w = new StandIn(onMessage);
    workers.push(w);
    return /** @type {any} */ (w);
  });
  return { client, workers };
}

const later = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("TC-VAL-04 a request is answered with the value of its identifier, and requests run one at a time in their order", async () => {
  /** @type {string[]} */
  const order = [];
  const { client, workers } = clientOver((w, m) => {
    order.push(`start ${m.text}`);
    setTimeout(() => {
      order.push(`end ${m.text}`);
      w.answer({ id: m.id, value: m.text.toUpperCase() });
    }, 10);
  });
  const answers = await Promise.all([client.request({ text: "a" }, { limit: 500 }), client.request({ text: "b" }, { limit: 500 })]);
  assert.deepEqual(answers, [{ ok: true, value: "A" }, { ok: true, value: "B" }]);
  assert.deepEqual(order, ["start a", "end a", "start b", "end b"]);
  assert.equal(workers.length, 1, "one worker serves both requests");
  assert.notEqual(workers[0].received[0].id, workers[0].received[1].id);
});

test("TC-VAL-04 a worker that does not answer within the limit is ended and replaced, and its request is answered as not checked with the cause", async () => {
  const { client, workers } = clientOver((w, m) => {
    if (m.text === "hang") return;
    w.answer({ id: m.id, value: "checked" });
  });
  const started = Date.now();
  const hung = await client.request({ text: "hang" }, { limit: 40 });
  assert.deepEqual(hung, { ok: false, cause: "timeout", detail: "", limit: 40, step: "" });
  assert.ok(Date.now() - started < 400, "the answer came long after the limit");
  assert.equal(workers[0].terminated, true, "the worker that hung still runs");
  assert.deepEqual(await client.request({ text: "next" }, { limit: 40 }), { ok: true, value: "checked" });
  assert.equal(workers.length, 2, "the next request did not get a new worker");
  assert.equal(workers[1].terminated, false);
});

test("TC-VAL-04 the answer for a request that timed out names the step the worker last reported", async () => {
  const { client } = clientOver((w, m) => {
    w.answer({ id: m.id, step: "Streichung" });
    w.answer({ id: m.id, step: "Ergänzung" });
  });
  assert.deepEqual(await client.request({ text: "x" }, { limit: 30 }), { ok: false, cause: "timeout", detail: "", limit: 30, step: "Ergänzung" });
});

test("TC-VAL-04 a request waiting behind one that hangs is not answered with it: it runs on the replacement with its own full limit", async () => {
  const { client, workers } = clientOver((w, m) => {
    if (m.text === "hang") return;
    setTimeout(() => w.answer({ id: m.id, value: "checked" }), 35);
  });
  const first = client.request({ text: "hang" }, { limit: 50 });
  const second = client.request({ text: "fine" }, { limit: 50 });
  assert.equal((await first).ok, false);
  assert.deepEqual(await second, { ok: true, value: "checked" });
  assert.equal(workers.length, 2);
  assert.deepEqual(workers[1].received.map((m) => m.text), ["fine"]);
});

test("TC-SAV-07 a worker that fails ends its request with the cause and is replaced", async () => {
  const { client, workers } = clientOver((w, m) => {
    if (m.text === "crash") setTimeout(() => w.fail("Unexpected token"), 5);
    else w.answer({ id: m.id, value: "checked" });
  });
  assert.deepEqual(await client.request({ text: "crash" }, { limit: 500 }), { ok: false, cause: "crash", detail: "Unexpected token", limit: 500, step: "" });
  assert.equal(workers[0].terminated, true);
  assert.deepEqual(await client.request({ text: "next" }, { limit: 500 }), { ok: true, value: "checked" });
  assert.equal(workers.length, 2);
});

test("TC-SAV-07 a worker that cannot be started ends the request with the cause", async () => {
  const client = createWorkerClient(() => {
    throw new Error("Worker blocked");
  });
  assert.deepEqual(await client.request({ text: "x" }, { limit: 500 }), { ok: false, cause: "crash", detail: "Worker blocked", limit: 500, step: "" });
});

test("TC-VAL-04 an error the worker reports for a request is its cause, and the worker is replaced before the next request, since its runtime may be broken", async () => {
  const { client, workers } = clientOver((w, m) => w.answer(m.text === "bad" ? { id: m.id, error: "Access with null pointer" } : { id: m.id, value: 1 }));
  assert.deepEqual(await client.request({ text: "bad" }, { limit: 500 }), { ok: false, cause: "error", detail: "Access with null pointer", limit: 500, step: "" });
  assert.equal(workers[0].terminated, true);
  assert.deepEqual(await client.request({ text: "good" }, { limit: 500 }), { ok: true, value: 1 });
  assert.equal(workers.length, 2);
  assert.equal(workers[1].terminated, false);
});

test("TC-VAL-04 a waiting request is replaced by a newer one of the same kind, and the one that runs is left alone", async () => {
  const { client, workers } = clientOver((w, m) => setTimeout(() => w.answer({ id: m.id, value: m.text }), 20));
  const running = client.request({ text: "one" }, { limit: 500, key: "text" });
  const waiting = client.request({ text: "two" }, { limit: 500, key: "text" });
  const other = client.request({ text: "other kind" }, { limit: 500, key: "selection" });
  const newest = client.request({ text: "three" }, { limit: 500, key: "text" });
  assert.deepEqual(await waiting, { ok: false, cause: "superseded", detail: "", limit: 500, step: "" });
  assert.deepEqual(await Promise.all([running, other, newest]), [{ ok: true, value: "one" }, { ok: true, value: "other kind" }, { ok: true, value: "three" }]);
  assert.deepEqual(workers[0].received.map((m) => m.text), ["one", "other kind", "three"]);
});

test("TC-VAL-04 an answer that belongs to no running request changes nothing", async () => {
  /** @type {StandIn | null} */
  let first = null;
  const { client } = clientOver((w, m) => {
    first ??= w;
    if (m.text === "hang") return;
    setTimeout(() => w.answer({ id: m.id, value: "second" }), 20);
  });
  const hung = await client.request({ text: "hang" }, { limit: 20 });
  assert.equal(hung.ok, false);
  const next = client.request({ text: "next" }, { limit: 500 });
  await later(5);
  // The ended worker answers late, with the identifier of the request that timed out and with the one now running.
  /** @type {any} */ (first).answer({ id: 1, value: "late" });
  /** @type {any} */ (first).answer({ id: 2, value: "late" });
  assert.deepEqual(await next, { ok: true, value: "second" });
});

test("TC-VAL-04 cancel ends the worker and answers the running and the waiting requests as superseded, and the next request gets a new worker", async () => {
  const { client, workers } = clientOver((w, m) => {
    if (m.text === "hang") return;
    w.answer({ id: m.id, value: "checked" });
  });
  const running = client.request({ text: "hang" }, { limit: 60000 });
  const waiting = client.request({ text: "fine" }, { limit: 60000 });
  client.cancel();
  assert.equal((await running).cause, "superseded");
  assert.equal((await waiting).cause, "superseded");
  assert.equal(workers[0].terminated, true);
  assert.deepEqual(await client.request({ text: "fine" }, { limit: 500 }), { ok: true, value: "checked" });
  assert.equal(workers.length, 2);
});

test("TC-VAL-04 a worker may send a first part of its answer, which its request hears before the whole and no other request hears", async () => {
  /** @type {any[]} */
  const parts = [];
  const { client } = clientOver((w, m) => {
    w.answer({ id: m.id, part: { state: "ok" } });
    setTimeout(() => {
      parts.push("whole");
      w.answer({ id: m.id, value: m.text });
      w.answer({ id: m.id, part: "late" });
    }, 10);
  });
  assert.deepEqual(await client.request({ text: "a" }, { limit: 500, part: (value) => parts.push(value) }), { ok: true, value: "a" });
  assert.deepEqual(await client.request({ text: "b" }, { limit: 500 }), { ok: true, value: "b" });
  assert.deepEqual(parts, [{ state: "ok" }, "whole", "whole"]);
});
