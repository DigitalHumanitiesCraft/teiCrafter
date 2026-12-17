// Schema validation for the editor. The work runs in a module worker
// (js/validate-worker.js), so compiling a large schema, which takes seconds for
// TEI All, never blocks typing or the interface. `prepare` compiles the schema
// ahead of the first validation, and the worker keeps it for the session.
// Which schema is used is decided by `chooseSchema` from the schemas
// of the edition: the strictest one that loads, with TEI All as the fallback.

import { createWorkerClient } from "./lib/worker-client.js";
import { t } from "./labels.js";

/** @typedef {{ message: string, line: number, column: number }} Diagnostic */
/** @typedef {{ url: string, label: string, fallback?: boolean }} SchemaEntry an entry of the slot schemas of the edition */

/**
 * The first schema of the list, ordered strictest first, whose file loads,
 * with its RELAX NG text for the check of the action registry.
 * @param {SchemaEntry[]} schemas
 * @returns {Promise<SchemaEntry & { text: string, skipped: string[] }>}
 */
export async function chooseSchema(schemas) {
  const skipped = [];
  for (const entry of schemas) {
    try {
      // Absolute, since the worker would resolve a relative URL against js/.
      const url = new URL(entry.url, document.baseURI).href;
      // Revalidated, so that an updated schema is read at once; an unchanged one answers 304.
      const r = await fetch(url, { cache: "no-cache" });
      if (r.ok) return { ...entry, url, text: await r.text(), skipped };
      skipped.push(t("schema.skippedStatus", { schema: entry.label, status: String(r.status) }));
    } catch {
      skipped.push(t("schema.skippedUnreachable", { schema: entry.label }));
    }
  }
  throw new Error(t("schema.noneLoaded", { schemas: skipped.join(", ") }));
}

/**
 * The validator behind its worker. Every request ends within `limit`
 * milliseconds: with the findings, or as not checked with the cause, after
 * which the worker is replaced and compiles the schema again.
 * @param {number} limit
 */
export function createValidator(limit) {
  const client = createWorkerClient(() => new Worker(new URL("./validate-worker.js", import.meta.url), { type: "module" }));
  return {
    /** Compiles the schema in the background, so the first validation does not wait for it. @param {string} schemaUrl */
    prepare(schemaUrl) {
      return client.request({ kind: "prepare", schemaUrl }, { limit });
    },
    /**
     * @param {string} xml a well-formed document @param {string} schemaUrl
     * @returns {Promise<import("./lib/worker-client.js").Answer>} the value is a list of Diagnostic, empty when valid
     */
    validate(xml, schemaUrl) {
      return client.request({ kind: "validate", xml, schemaUrl }, { limit });
    },
  };
}

/**
 * The project rules of the edition behind a worker of their own, so that rules
 * caught in a long evaluation, when the time limit ends that worker, never
 * cost the compiled schema of the validator. Every request ends within
 * `limit` milliseconds, with the findings or as not checked with the cause.
 * Each caller takes a checker of its own, so the automatic phase never waits
 * behind a run of the dialog, and a newer request takes the place of one that
 * still waits.
 * @param {number} limit
 */
export function createRulesChecker(limit) {
  const client = createWorkerClient(() => new Worker(new URL("./validate-worker.js", import.meta.url), { type: "module" }));
  return {
    /**
     * @param {string} xml a well-formed document @param {string} rulesUrl absolute @param {string} phase
     * @returns {Promise<import("./lib/worker-client.js").Answer>} the value is a list of Finding of js/schematron.js
     */
    run(xml, rulesUrl, phase) {
      return client.request({ kind: "rules", xml, rulesUrl, phase }, { limit, key: "rules" });
    },
    /** Ends a run whose answer is no longer wanted. */
    cancel: () => client.cancel(),
  };
}
