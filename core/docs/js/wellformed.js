// Well-formedness as libxml2 reads it, for the check worker and its tests.
// libxml2-wasm turns every message of the parser into an exception, warnings
// included, and keeps neither level nor code. This module parses through the
// library's own low-level functions instead, so a warning stays a warning and
// a limit of the parser is recognised by its code, never by text that a
// document can put into a message.

/** @typedef {{ level: number, code: number, message: string, line: number, column: number }} XmlMessage */
/** @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts */
/** @typedef {{ wellFormed: true, facts: HeaderFacts, messages: XmlMessage[] } | { wellFormed: false, messages: XmlMessage[] }} Reading */

const TEI = { t: "http://www.tei-c.org/ns/1.0" };

/** libxml2's xmlErrorLevel: 1 warning, 2 error, 3 fatal error. */
const WARNING = 1;
/** XML_ERR_RESOURCE_LIMIT: a limit of the parser, such as nesting depth or the length of a text node. */
const RESOURCE_LIMIT = 114;
/** XML_WAR_UNKNOWN_VERSION: a version 1.x other than 1.0, read by the rules of 1.0. */
const UNKNOWN_VERSION = 97;

/** @type {Promise<{ lib: any, raw: any, collect: (sink: XmlMessage[]) => number }> | null} */
let runtime = null;

function loadRuntime() {
  return (runtime ??= (async () => {
    const lib = await import("../vendor/libxml2-wasm/lib/index.mjs");
    const raw = await import("../vendor/libxml2-wasm/lib/libxml2.mjs");
    /** @type {XmlMessage[]} */
    let sink = [];
    // A deliberate shortcut: level and code are read from libxml2's public
    // struct xmlError { int domain; int code; char *message; xmlErrorLevel
    // level; char *file; int line; ... } through the library's accessor for
    // the field `line` at offset 20, moved back to offsets 4 and 12. Upgrade
    // path: read them through the library once it exposes them.
    const at = (/** @type {number} */ err, /** @type {number} */ offset) => raw.XmlErrorStruct.line(err + offset - 20);
    const handler = raw.addFunction((/** @type {number} */ _index, /** @type {number} */ err) => {
      sink.push({ level: at(err, 12), code: at(err, 4), message: String(raw.XmlErrorStruct.message(err)).trim(), line: raw.XmlErrorStruct.line(err), column: raw.XmlErrorStruct.col(err) });
    }, "vii");
    return {
      lib,
      raw,
      collect(next) {
        sink = next;
        return handler;
      },
    };
  })());
}

/**
 * Reads a text with libxml2 and returns every message with its level and
 * code, and the facts of the header where libxml2 built a document without
 * an error. A warning alone keeps the text well-formed.
 * @param {string} text
 * @returns {Promise<Reading>}
 */
export async function readXml(text) {
  const { lib, raw, collect } = await loadRuntime();
  /** @type {XmlMessage[]} */
  const messages = [];
  const ctxt = raw.xmlNewParserCtxt();
  let ptr = 0;
  try {
    raw.xmlCtxtSetErrorHandler(ctxt, collect(messages), 0);
    // The text is a string, so an encoding its declaration names says nothing
    // about it; believed, it would turn letters into others or into errors.
    ptr = raw.xmlReadString(ctxt, text, null, "utf-8", 0);
  } finally {
    raw.xmlFreeParserCtxt(ctxt);
  }
  if (!ptr || messages.some((m) => m.level > WARNING)) {
    if (ptr) raw.xmlFreeDoc(ptr);
    // No document and no message is a check that could not run, not a fault of the text.
    if (!messages.length) throw new Error("libxml2 hat das Dokument ohne Meldung nicht gelesen");
    return { wellFormed: false, messages };
  }
  const doc = lib.XmlDocument.getInstance(ptr);
  try {
    /** @type {Record<string, string>} */
    const idnos = {};
    for (const el of doc.find("//t:idno", TEI)) idnos[el.attr("type")?.value ?? ""] = el.content.trim();
    return {
      wellFormed: true,
      messages,
      facts: {
        title: doc.get("(//t:title)[1]", TEI)?.content.trim() ?? "",
        idnos,
        pageCount: Number(doc.eval("count(//t:pb)", TEI)),
        status: doc.get("(//*[local-name()='revisionDesc'])[1]")?.attr("status")?.value ?? "",
      },
    };
  } finally {
    doc.dispose();
  }
}

/**
 * What a reading says about the text: well-formed, the first error as the
 * fault it is, or not checked for a limit of libxml2 with the reason in
 * words a TEI editor understands. A text is not checked only when the limit
 * is all libxml2 reports against it.
 * @param {Reading} reading
 * @returns {{ state: "ok", facts: HeaderFacts } | { state: "error", error: { message: string, line: number, column: number } } | { state: "unchecked", why: string }}
 */
export function verdictOf(reading) {
  const errors = reading.messages.filter((m) => m.level > WARNING);
  if (reading.wellFormed) {
    // libxml2 reads a declared version 1.1 by the rules of 1.0, which differ in what a name or a control character may be.
    const v11 = reading.messages.find((m) => m.code === UNKNOWN_VERSION && /^Unsupported version '1\.1'$/.test(m.message));
    if (v11) return { state: "unchecked", why: "Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1. Nach den Regeln von 1.0 hat sie keinen Fehler gefunden, nach denen von 1.1 kann sie es nicht bestätigen." };
    return { state: "ok", facts: reading.facts };
  }
  const [first] = errors;
  if (errors.length === 1 && first.code === RESOURCE_LIMIT) {
    const at = first.line ? ` in Zeile ${first.line}` : "";
    const depth = /^Excessive depth in document: (\d+),? use XML_PARSE_HUGE option$/.exec(first.message);
    if (depth) return { state: "unchecked", why: `Die Prüfung liest Elemente nur bis zu einer Verschachtelungstiefe von ${depth[1]} und hat${at} aufgehört, wo das Dokument tiefer verschachtelt ist. Was danach folgt, hat sie nicht gelesen.` };
    return { state: "unchecked", why: `Die Prüfung hat${at} aufgehört, weil das Dokument dort eine Grenze überschreitet, bis zu der sie Text oder Verschachtelung liest. Was danach folgt, hat sie nicht gelesen.` };
  }
  return { state: "error", error: { message: first.message, line: first.line, column: first.column } };
}
