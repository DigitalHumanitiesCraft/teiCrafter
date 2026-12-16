// Two parsers that share no code with docs/js/lib/xmlscan.js, so a test can
// confirm what the scanner reports instead of checking the scanner against
// itself (TC-SEC-02). libxml2 decides well-formedness and the parsed values;
// the Lezer XML grammar of the editor gives the offsets, which libxml2 does
// not expose. Lezer recovers from errors, so its offsets count only for a
// text libxml2 accepts.

import { XmlDocument } from "../../docs/core/vendor/libxml2-wasm/lib/index.mjs";
import { xml } from "../../docs/core/vendor/codemirror/codemirror.js";

export const TEI_NS = "http://www.tei-c.org/ns/1.0";

/** Runs `fn` on the libxml2 document of a text and frees it. @template T @param {string} text @param {(doc: XmlDocument) => T} fn */
export function withDocument(text, fn) {
  const doc = XmlDocument.fromString(text);
  try {
    return fn(doc);
  } finally {
    doc.dispose();
  }
}

/** Whether libxml2 parses the text without an error. @param {string} text */
export function wellFormed(text) {
  try {
    XmlDocument.fromString(text).dispose();
    return true;
  } catch {
    return false;
  }
}

const KINDS = { Comment: "comment", Cdata: "cdata", ProcessingInst: "pi", DoctypeDecl: "doctype" };

/**
 * The markup of a text as the Lezer grammar reads it, in the form the scanner
 * reports: tags with name and attribute offsets, and the other constructs.
 * @param {string} text
 */
export function lezerMarkup(text) {
  const out = [];
  xml().language.parser.parse(text).iterate({
    enter(node) {
      const kind = KINDS[node.name];
      if (kind) {
        out.push({ kind, from: node.from, to: node.to });
        return false;
      }
      if (node.name !== "OpenTag" && node.name !== "CloseTag" && node.name !== "SelfClosingTag") return;
      const tag = node.node;
      const name = tag.getChild("TagName");
      const attributes = tag.getChildren("Attribute").map((a) => {
        const n = a.getChild("AttributeName");
        const v = a.getChild("AttributeValue");
        return { name: text.slice(n.from, n.to), nameFrom: n.from, nameTo: n.to, valueFrom: v.from + 1, valueTo: v.to - 1, quote: text[v.from] };
      });
      const kind2 = node.name === "OpenTag" ? "start" : node.name === "CloseTag" ? "end" : "empty";
      out.push({ kind: kind2, from: node.from, to: node.to, name: name ? text.slice(name.from, name.to) : "", attributes });
      return false;
    },
  });
  return out;
}
