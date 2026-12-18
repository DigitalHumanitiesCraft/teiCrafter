// Schema validation off the main thread: this module worker owns the
// libxml2-wasm runtime and the compiled schemas, so compiling a large schema
// such as TEI All never freezes the editor. It is reached through
// js/lib/worker-client.js, which sends one request at a time and ends this
// worker when a request exceeds its time limit. Requests:
//   { id, kind: "prepare", schemaUrl }        compile ahead of the first use, answered with { id, value: true }
//   { id, kind: "validate", xml, schemaUrl }  answered with { id, value: problems } or { id, error }
//   { id, kind: "rules", xml, rulesUrl, phase } answered with { id, value: findings } or { id, error }
import { t, takeLabels } from "./labels.js";
import { evaluateRules } from "./schematron.js";


/** @typedef {{ message: string, line: number, column: number }} Diagnostic */

/** @type {Promise<any> | null} */
let runtime = null;
/** @type {Map<string, Promise<any>>} compiled validators per schema URL */
const compiled = new Map();

const loadRuntime = () => (runtime ??= import("../vendor/libxml2-wasm/lib/index.mjs"));

/** @param {string} schemaUrl */
function validatorFor(schemaUrl) {
  let ready = compiled.get(schemaUrl);
  if (ready) return ready;
  ready = (async () => {
    const [lib, text] = await Promise.all([
      loadRuntime(),
      fetch(schemaUrl, { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(t("worker.schemaNotLoaded", { status: r.status }));
        return r.text();
      }),
    ]);
    return lib.RelaxNGValidator.fromDoc(
      lib.XmlDocument.fromString(text, {
        encoding: "utf-8",
        option: lib.ParseOption.XML_PARSE_NONET | lib.ParseOption.XML_PARSE_HUGE,
      }),
    );
  })();
  // A failed compile is tried again on the next request.
  ready.catch(() => compiled.delete(schemaUrl));
  compiled.set(schemaUrl, ready);
  return ready;
}

/**
 * @param {string} xml a well-formed document @param {string} schemaUrl
 * @returns {Promise<Diagnostic[]>} empty when valid
 */
async function validate(xml, schemaUrl) {
  const validator = await validatorFor(schemaUrl);
  const { XmlDocument, ParseOption } = await loadRuntime();
  // The text is a string, so the encoding its declaration names says nothing about it, as in the check worker.
  // Match wellformed.js parse flags so deep nesting, >65535 lines and duplicate xml:id reach RelaxNG validation.
  const option = ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_HUGE | ParseOption.XML_PARSE_BIG_LINES | ParseOption.XML_PARSE_SKIP_IDS;
  const doc = XmlDocument.fromString(xml, { encoding: "utf-8", option });
  try {
    validator.validate(doc);
    return [];
  } catch (error) {
    const details = Array.isArray(/** @type {any} */ (error)?.details) ? /** @type {any} */ (error).details : [];
    if (!details.length) return [{ message: String(error), line: 0, column: 0 }];
    return details.map((/** @type {any} */ d) => ({ message: String(d.message ?? "").trim(), line: Number(d.line ?? 0), column: Number(d.col ?? 0) }));
  } finally {
    doc.dispose();
  }
}

/**
 * Evaluates a phase of the project rules of the edition over a well-formed
 * document. The rules are read anew for each request, so an updated file
 * counts at once; an unchanged one answers 304.
 * @param {string} xml @param {string} rulesUrl @param {string} phase
 */
async function checkRules(xml, rulesUrl, phase) {
  const [lib, text] = await Promise.all([
    loadRuntime(),
    fetch(rulesUrl, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(t("worker.rulesNotLoaded", { status: r.status }));
      return r.text();
    }),
  ]);
  return evaluateRules(lib, xml, text, phase);
}

self.addEventListener("message", async (/** @type {MessageEvent} */ event) => {
  const request = event.data;
  takeLabels(request.labels);
  try {
    if (request.kind === "prepare") {
      await validatorFor(request.schemaUrl);
      self.postMessage({ id: request.id, value: true });
    } else if (request.kind === "validate") {
      self.postMessage({ id: request.id, value: await validate(request.xml, request.schemaUrl) });
    } else if (request.kind === "rules") {
      self.postMessage({ id: request.id, value: await checkRules(request.xml, request.rulesUrl, request.phase) });
    } else throw new Error(t("worker.unknown", { kind: request.kind }));
  } catch (error) {
    self.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) });
  }
});
