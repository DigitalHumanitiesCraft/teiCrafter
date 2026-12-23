// One client for the workers of the editor. A request gets an identifier and
// a time limit and is answered in every case: with the value the worker sent,
// or as not checked with the cause. A worker that exceeds the limit, fails or
// answers that it could not run the request is ended and replaced, since a
// worker caught in a loop reads no message that could stop it, and one whose
// runtime broke, such as a compiled library that lost memory to an exception,
// would fail every later request the same way. Requests run one at a time, so the limit of a request counts
// the time the worker spent on it and not the time it waited. Nothing here
// words a message for a person; the caller does that from the cause.
//
// The worker receives { id, ...message } and answers { id, value }, or
// { id, error } with a reason. In between it may send { id, step } to name
// what it is working on, which a time-out then reports, or { id, part } with
// a first part of the answer. The texts of the
// interface go along with the first request to each worker and again when the
// language changes, as data, since a worker reads no module state of the page
// (js/labels.js).

import { labelsData } from "../labels.js";

/**
 * @typedef {{ ok: true, value: any }} Checked
 * @typedef {{ ok: false, cause: "timeout" | "crash" | "error" | "superseded", detail: string, limit: number, step: string }} Unchecked
 *   `timeout`: no answer within `limit` milliseconds, `step` being the last
 *   step the worker named; `crash`: the worker failed or could not be started;
 *   `error`: the worker answered with a reason; `superseded`: a newer request
 *   of the same key took the place of this one before it was sent
 * @typedef {Checked | Unchecked} Answer
 * @typedef {{ id: number, message: object, limit: number, key: string, step: string, timer: any, part?: (value: any) => void, resolve: (answer: Answer) => void }} Job
 */

/**
 * @param {() => Worker} spawn starts the worker; called again for a replacement
 */
export function createWorkerClient(spawn) {
  /** @type {Worker | null} */
  let worker = null;
  let serial = 0;
  /** @type {Job[]} */
  const waiting = [];
  /** @type {Job | null} */
  let running = null;
  /** The texts the current worker has, so they are sent once. @type {object | null} */
  let told = null;

  /** @param {Job} job @param {Unchecked["cause"]} cause @param {string} [detail] @returns {Unchecked} */
  const unchecked = (job, cause, detail = "") => ({ ok: false, cause, detail, limit: job.limit, step: job.step });

  /** Answers the running request and sends the next. @param {Answer} answer */
  function finish(answer) {
    const job = running;
    if (!job) return;
    running = null;
    clearTimeout(job.timer);
    job.resolve(answer);
    send();
  }

  /** Ends the worker, so the next request starts a new one. */
  function end() {
    const w = worker;
    worker = null;
    try {
      w?.terminate();
    } catch {
      // A worker that cannot be ended is still never sent another request.
    }
  }

  function ensure() {
    if (worker) return worker;
    const w = spawn();
    // An ended worker may still deliver events; only the current one counts.
    w.addEventListener("message", (/** @type {MessageEvent} */ e) => {
      if (w !== worker || !running || e.data?.id !== running.id) return;
      if ("step" in e.data) running.step = String(e.data.step);
      else if ("part" in e.data) running.part?.(e.data.part);
      else if ("error" in e.data) {
        // A finding about the text is a value; an error is the worker failing, so the next request gets a fresh one.
        end();
        finish(unchecked(running, "error", String(e.data.error)));
      }
      else finish({ ok: true, value: e.data.value });
    });
    const failed = (/** @type {any} */ e) => {
      e.preventDefault?.();
      if (w !== worker) return;
      end();
      if (running) finish(unchecked(running, "crash", String(e.message ?? "")));
    };
    w.addEventListener("error", failed);
    w.addEventListener("messageerror", failed);
    worker = w;
    told = null;
    return w;
  }

  function send() {
    const job = waiting.shift();
    if (running || !job) {
      if (job) waiting.unshift(job);
      return;
    }
    running = job;
    try {
      const w = ensure();
      const labels = labelsData();
      w.postMessage({ id: job.id, ...job.message, ...(told === labels ? {} : { labels }) });
      told = labels;
    } catch (err) {
      end();
      finish(unchecked(job, "crash", err instanceof Error ? err.message : String(err)));
      return;
    }
    job.timer = setTimeout(() => {
      if (running !== job) return;
      end();
      finish(unchecked(job, "timeout"));
    }, job.limit);
  }

  return {
    /**
     * Ends the worker and answers the running and every waiting request as
     * superseded, for a caller whose question no longer stands, such as a
     * dialog that was closed; the next request starts a new worker.
     */
    cancel() {
      for (const job of waiting.splice(0)) job.resolve(unchecked(job, "superseded"));
      if (!running) return;
      end();
      finish(unchecked(running, "superseded"));
    },
    /**
     * @param {object} message what the worker is asked, without the identifier
     * @param {{ limit: number, key?: string, part?: (value: any) => void }} options `limit` in milliseconds
     *   from the moment the request is sent to the worker; a request waiting
     *   with the same non-empty `key` is answered as superseded; `part` takes
     *   what the worker knows before the whole answer
     * @returns {Promise<Answer>} never rejects
     */
    request(message, { limit, key = "", part }) {
      return new Promise((resolve) => {
        const job = { id: ++serial, message, limit, key, part, step: "", timer: 0, resolve };
        const old = key ? waiting.findIndex((j) => j.key === key) : -1;
        if (old >= 0) waiting.splice(old, 1)[0].resolve(unchecked(job, "superseded"));
        waiting.push(job);
        send();
      });
    },
  };
}
