// Well-formedness as libxml2 reads it, for the check worker and its tests.
// libxml2-wasm turns every message of the parser into an exception, warnings
// included, and keeps neither level nor code. This module parses through the
// library's own low-level functions instead, so a warning stays a warning and
// a limit of the parser is recognised by its code, never by text that a
// document can put into a message alone.

/** @typedef {{ level: number, code: number, message: string, line: number, column: number }} XmlMessage */
/** @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts */
/** @typedef {{ wellFormed: true, facts: HeaderFacts, messages: XmlMessage[] } | { wellFormed: false, messages: XmlMessage[] }} Reading */

const TEI = { t: "http://www.tei-c.org/ns/1.0" };

/** libxml2's xmlErrorLevel: 1 warning, 2 error, 3 fatal error. */
const WARNING = 1;
/** XML_WAR_UNKNOWN_VERSION: a version 1.x other than 1.0, read by the rules of 1.0. */
const UNKNOWN_VERSION = 97;
/**
 * Codes that only ever mean a limit of libxml2, as measured in the vendored
 * build: XML_ERR_NO_MEMORY (2), XML_ERR_RESOURCE_LIMIT (114: nesting depth,
 * a text node, an attribute value, the content of a processing instruction,
 * a CDATA section or a namespace name beyond 10 000 000 characters, the
 * nesting and the amplification of entities) and XML_ERR_NAME_TOO_LONG
 * (110: an element, attribute, entity or processing instruction name beyond
 * 50 000 characters).
 */
const LIMIT_CODES = new Set([2, 110, 114]);
/** A code that also names a real fault, a limit only with exactly this message: a comment beyond 10 000 000 characters. */
const LIMIT_MESSAGES = new Map([[45, /^Comment too big found$/]]);
/** XML_ERR_INVALID_HEX_CHARREF, _DEC_CHARREF, _CHARREF and _CHAR: what a character or a character reference may be, which XML 1.0 and 1.1 decide differently. */
const CHARACTER_CODES = new Set([6, 7, 8, 9]);
/** A code of messages this module words itself, for texts it does not hand to libxml2. */
const OWN = 0;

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
  const own = beforeParser(text);
  if (own) return { wellFormed: false, messages: [own] };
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
    // The facts of the document are those of its header: an idno or a title in
    // the body names another work, and the status is the one the acceptance writes.
    const header = doc.get("(//t:teiHeader)[1]", TEI);
    /** @type {Record<string, string>} */
    const idnos = {};
    for (const el of header?.find("t:fileDesc//t:idno", TEI) ?? []) idnos[el.attr("type")?.value ?? ""] = el.content.trim();
    return {
      wellFormed: true,
      messages,
      facts: {
        title: header?.get("(t:fileDesc//t:title)[1]", TEI)?.content.trim() ?? "",
        idnos,
        pageCount: Number(doc.eval("count(//t:pb)", TEI)),
        status: header?.get("t:revisionDesc", TEI)?.attr("status")?.value ?? "",
      },
    };
  } finally {
    doc.dispose();
  }
}

/**
 * The fault of a text that is not handed to libxml2, or null: an empty text,
 * whose reading libxml2 reports as no document without a message, and a lone
 * surrogate, which the library's string conversion swallows together with the
 * code unit after it, so a fault behind it would go unseen.
 * @param {string} text
 * @returns {XmlMessage | null}
 */
function beforeParser(text) {
  if (!text.trim()) return { level: 3, code: OWN, message: "Das Dokument enthält kein Element. Ein TEI-Dokument braucht mindestens ein Wurzelelement wie <TEI>.", line: 1, column: 1 };
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x0a) {
      line++;
      lineStart = i + 1;
    } else if (c >= 0xd800 && c <= 0xdfff) {
      const next = text.charCodeAt(i + 1);
      if (c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) i++;
      else {
        const point = `U+${c.toString(16).toUpperCase()}`;
        return { level: 3, code: OWN, message: `Der Code-Punkt ${point} ist die Hälfte eines Ersatzpaars ohne die andere Hälfte. Er ist kein Zeichen und darf in XML nicht stehen.`, line, column: i - lineStart + 1 };
      }
    }
  }
  return null;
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
  // libxml2 reads a declared version 1.1 by the rules of 1.0, which differ in what a character may be.
  const v11 = reading.messages.some((m) => m.code === UNKNOWN_VERSION && /^Unsupported version '1\.1'$/.test(m.message));
  if (reading.wellFormed) {
    if (v11) return { state: "unchecked", why: "Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1. Nach den Regeln von 1.0 hat sie keinen Fehler gefunden, nach denen von 1.1 kann sie es nicht bestätigen." };
    return { state: "ok", facts: reading.facts };
  }
  const errors = reading.messages.filter((m) => m.level > WARNING);
  const [first] = errors;
  // libxml2 stops at a limit, or reads on only to report what the limit cut off, so nothing after it is a finding.
  if (isLimit(first)) return { state: "unchecked", why: limitReason(first) };
  if (v11) {
    const fault = errors.find((m) => !CHARACTER_CODES.has(m.code));
    if (fault) return { state: "error", error: { message: fault.message, line: fault.line, column: fault.column } };
    const at = first.line ? ` in Zeile ${first.line}` : "";
    return { state: "unchecked", why: `Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1, und${at} steht ein Zeichen oder ein Zeichenverweis, den die beiden Versionen verschieden beurteilen. Dort hat sie aufgehört, was danach folgt, hat sie nicht gelesen.` };
  }
  return { state: "error", error: { message: first.message, line: first.line, column: first.column } };
}

/** @param {XmlMessage} m */
const isLimit = (m) => LIMIT_CODES.has(m.code) || !!LIMIT_MESSAGES.get(m.code)?.test(m.message);

/** The reason a limit gives, in words a TEI editor understands. @param {XmlMessage} m */
function limitReason(m) {
  const at = m.line ? ` in Zeile ${m.line}` : "";
  const rest = "Was danach folgt, hat sie nicht gelesen.";
  const depth = /^Excessive depth in document: (\d+),? use XML_PARSE_HUGE option$/.exec(m.message);
  if (depth) return `Die Prüfung liest Elemente nur bis zu einer Verschachtelungstiefe von ${depth[1]} und hat${at} aufgehört, wo das Dokument tiefer verschachtelt ist. ${rest}`;
  if (m.code === 110) return `Die Prüfung liest Namen von Elementen, Attributen, Entitäten und Verarbeitungsanweisungen nur bis zu einer Länge von 50 000 Zeichen und hat${at} aufgehört, wo ein Name länger ist. ${rest}`;
  if (m.code === 45) return `Die Prüfung liest Kommentare nur bis zu einer Länge von 10 000 000 Zeichen und hat${at} aufgehört, wo ein Kommentar länger ist. ${rest}`;
  if (m.code === 2) return `Der Prüfung reichte der Speicher nicht, um das Dokument zu lesen. Sie hat${at} aufgehört. ${rest}`;
  return `Die Prüfung hat${at} aufgehört, weil das Dokument dort eine Grenze überschreitet, bis zu der sie Text, Verschachtelung oder Entitäten liest. ${rest}`;
}
