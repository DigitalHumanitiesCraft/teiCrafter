import assert from "node:assert/strict";
import { parseEdition, serialize } from "../../docs/js/editor/edition.js";
import { decodeXmlBytes, encodeXmlBytes } from "../../docs/js/editor/file-encoding.js";
import { teiRootProblem } from "../../docs/js/editor/tei-document.js";

export function openEditionBytes(bytes) {
  const { text, bom } = decodeXmlBytes(bytes);
  const state = parseEdition(text);
  const rootProblem = teiRootProblem(state.doc);
  if (rootProblem) throw new Error(rootProblem);
  return { state, bom };
}

export function serializeEditionBytes(state, bom) {
  return Buffer.from(encodeXmlBytes(serialize(state), { bom }));
}

export function assertExactBytes(actual, expected, label) {
  assert.ok(actual.equals(expected), `${label}: XML bytes differ`);
}
