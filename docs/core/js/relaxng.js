// RELAX NG validation of a document with libxml2, for the validation worker
// and its tests. The library's own validate() keeps the message and the line
// libxml2 wrote into the error, which is wrong from line 65,535 on
// (nodelines.js), and drops the node, so the errors are collected here.

import { t } from "./labels.js";
import { nodeLines, withPlace } from "./nodelines.js";

/** @typedef {{ message: string, line: number, column: number }} Diagnostic */

/** @type {{ message: string, node: number }[]} the errors of the run at hand */
let sink = [];
/** The error handler in the table of the runtime, added once. */
let handler = 0;

/** @param {any} raw */
function collector(raw) {
  // A deliberate shortcut as in wellformed.js: the field `node` of the public
  // struct xmlError stands at offset 48 and is read through the library's
  // accessor for `line` at offset 20. Upgrade path: read it through the
  // library once it exposes it.
  return (handler ||= raw.addFunction((/** @type {number} */ _index, /** @type {number} */ err) => {
    sink.push({ message: String(raw.XmlErrorStruct.message(err) ?? "").trim(), node: raw.XmlErrorStruct.line(err + 48 - 20) });
  }, "vii"));
}

/**
 * @param {any} lib the libxml2-wasm module @param {any} raw its low-level module libxml2.mjs
 * @param {any} validator a compiled RelaxNGValidator
 * @param {string} xml a well-formed document
 * @returns {Diagnostic[]} empty when valid
 */
export function schemaFindings(lib, raw, validator, xml) {
  const { XML_PARSE_NONET, XML_PARSE_HUGE, XML_PARSE_BIG_LINES, XML_PARSE_SKIP_IDS } = lib.ParseOption;
  // The text is a string, so the encoding its declaration names says nothing about it, as in the check worker.
  // The flags of wellformed.js let deep nesting and duplicate xml:id reach the validation.
  const doc = lib.XmlDocument.fromString(xml, { encoding: "utf-8", option: XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS });
  const ctxt = raw.xmlRelaxNGNewValidCtxt(validator._ptr);
  sink = [];
  try {
    raw.xmlRelaxNGSetValidStructuredErrors(ctxt, collector(raw), 0);
    const result = raw.xmlRelaxNGValidateDoc(ctxt, doc._ptr);
    if (result === 0) return [];
    // A validation that could not run is no fault of the text.
    if (result < 0 || !sink.length) throw new Error(t("worker.validationSilent"));
    const lineOf = nodeLines(lib, doc, xml);
    return sink.map(({ message, node }) => {
      const line = lineOf(node);
      return { message: withPlace(message, line), line, column: 0 };
    });
  } finally {
    raw.xmlRelaxNGFreeValidCtxt(ctxt);
    doc.dispose();
  }
}
