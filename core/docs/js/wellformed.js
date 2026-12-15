// Well-formedness as libxml2 reads it, for the check worker and its tests.
// libxml2-wasm turns every message of the parser into an exception, warnings
// included, and keeps neither level nor code. This module parses through the
// library's own low-level functions instead, so a warning stays a warning and
// a limit of the parser is recognised by its code, never by text that a
// document can put into a message alone.

/** @typedef {{ level: number, code: number, message: string, line: number, column: number }} XmlMessage */
/** @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts */
/** @typedef {{ wellFormed: true, facts: HeaderFacts, messages: XmlMessage[] } | { wellFormed: false, messages: XmlMessage[], unchecked?: string }} Reading */

const TEI = { t: "http://www.tei-c.org/ns/1.0" };

/** libxml2's xmlErrorLevel: 1 warning, 2 error, 3 fatal error. */
const WARNING = 1;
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
/** A code of messages this module words itself, for texts it does not hand to libxml2. */
const OWN = 0;

// What the two versions allow is decided here from their productions and the
// text, never from a message of libxml2, which reads every document by the
// rules of 1.0 and words the same refusal differently in each place.
/** XML 1.1 §2.2 [2] Char ::= [#x1-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]. @param {number} c */
const isChar11 = (c) => (c >= 0x1 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);
/**
 * A character 1.1 [2] Char allows and XML 1.0 §2.2 [2] Char ::= #x9 | #xA |
 * #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF] does not. By
 * §4.1 WFC Legal Character a reference to it is legal in 1.1 only.
 * @param {number} c
 */
const only11 = (c) => c >= 0x1 && c <= 0x1f && c !== 0x9 && c !== 0xa && c !== 0xd;
/**
 * XML 1.1 §2.8 [23] XMLDecl ::= '<?xml' VersionInfo ..., [24] VersionInfo ::=
 * S 'version' Eq ("'" VersionNum "'" | '"' VersionNum '"'), [25] Eq ::= S? '=' S?.
 */
const DECLARES_11 = /^\uFEFF?<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.1\1/;
/** [66] CharRef ::= '&#' [0-9]+ ';' | '&#x' [0-9a-fA-F]+ ';' */
const CHAR_REF = /&#(?:x([0-9a-fA-F]+)|([0-9]+));/g;
/**
 * XML 1.1 §2.2 [2a] RestrictedChar ::= [#x1-#x8] | [#xB-#xC] | [#xE-#x1F] |
 * [#x7F-#x84] | [#x86-#x9F]. [1] document ::= ( prolog element Misc* ) -
 * ( Char* RestrictedChar Char* ): such a character may not be written, only
 * referred to. XML 1.0 §2.2 [2] Char ::= #x9 | #xA | #xD | [#x20-#xD7FF] |
 * [#xE000-#xFFFD] | [#x10000-#x10FFFF] allows #x7F to #x9F written, so
 * libxml2 accepts them where 1.1 does not.
 * @param {number} c
 */
const isRestricted11 = (c) => (c >= 0x1 && c <= 0x8) || c === 0xb || c === 0xc || (c >= 0xe && c <= 0x1f) || (c >= 0x7f && c <= 0x84) || (c >= 0x86 && c <= 0x9f);
/** @param {number} c */
const codePoint = (c) => `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;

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
  if (!DECLARES_11.test(text)) return parse(text);
  // XML 1.1 §2.11 ends a line at #x85 and #x2028 as well, which 1.0 reads as
  // characters that may not stand inside markup. Read as a space, which counts
  // as white space wherever a line end does, they keep the lines of the editor.
  // The XML declaration stays as it is: 1.1 makes them a fatal error there.
  const declaration = /^\uFEFF?<\?xml[^]*?\?>/.exec(text)?.[0].length ?? 0;
  const lines = text.slice(0, declaration) + text.slice(declaration).replace(/[\u0085\u2028]/g, " ");
  // A reference legal in 1.1 only is read as one to the tab, legal in both, of
  // the same length, so every line and column libxml2 names stays the one of
  // the text. Where §4.1 recognises no reference, in a comment, a processing
  // instruction, a CDATA section or a literal, the swap exchanges digits for
  // digits, which those places accept alike. A tab is white space and #x1 to
  // #x1F are not, so the tab is accepted wherever they are: an error of this
  // reading is an error in 1.1 as well.
  let swapped = false;
  const tabbed = lines.replace(CHAR_REF, (ref, hex, dec) => {
    if (!only11(parseInt(hex ?? dec, hex ? 16 : 10))) return ref;
    swapped = true;
    return `&#${"9".padStart(ref.length - 3, "0")};`;
  });
  const reading = await parse(tabbed);
  const written = writtenIn11(text);
  if (written) {
    const messages = [...reading.messages];
    // Before every error from its line on: libxml2 may report the same character there, by the rules of 1.0.
    const after = messages.findIndex((m) => m.level > WARNING && m.line >= written.line);
    messages.splice(after < 0 ? messages.length : after, 0, written);
    return { wellFormed: false, messages };
  }
  if (!reading.wellFormed || !swapped) return reading;
  // Only in markup do the tab and #x1 to #x1F differ: an entity whose value
  // refers to one can bring it into a tag, where 1.1 forbids it (§4.4.5,
  // [40] STag). There "~" stands in for them, like them a Char of both versions,
  // neither white space nor part of a name, nor a PubidChar [13]. A reading
  // that refuses it where the tab passed depends on the character put in.
  const tilde = await parse(lines.replace(CHAR_REF, (ref, hex, dec) => (only11(parseInt(hex ?? dec, hex ? 16 : 10)) ? "&#126;" : ref)));
  if (tilde.wellFormed) return reading;
  const line = tilde.messages.find((m) => m.level > WARNING)?.line ?? 0;
  const at = line ? `in Zeile ${line} ` : "";
  return {
    wellFormed: false,
    messages: tilde.messages,
    unchecked: `Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1 und verweist auf Zeichen, die XML 1.1 erlaubt und XML 1.0 nicht. Die Prüfung setzt dafür Zeichen ein, die beide Versionen erlauben, und ${at}hängt ihr Ergebnis davon ab, welches sie einsetzt. Deshalb kann sie nicht bestätigen, dass das Dokument nach 1.1 wohlgeformt ist.`,
  };
}

/**
 * The first character a document of version 1.1 may not write, or null:
 * one outside Char, which neither version allows, or a RestrictedChar.
 * @param {string} text
 * @returns {XmlMessage | null}
 */
function writtenIn11(text) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const c = /** @type {number} */ (text.codePointAt(i));
    if (c === 0x0a) {
      line++;
      lineStart = i + 1;
    }
    const at = { level: 3, code: OWN, line, column: i - lineStart + 1 };
    if (!isChar11(c)) return { ...at, message: `Das Zeichen ${codePoint(c)} ist in XML nicht erlaubt, weder in Version 1.0 noch in 1.1, auch nicht als Zeichenverweis.` };
    if (isRestricted11(c)) return { ...at, message: `Das Zeichen ${codePoint(c)} darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x${c.toString(16).toUpperCase()};.` };
    if (c > 0xffff) i++;
  }
  return null;
}

/**
 * One reading of libxml2, with every message and, without an error, the facts.
 * @param {string} text
 * @returns {Promise<Reading>}
 */
async function parse(text) {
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
 * is all libxml2 reports against it, or, under a declared version 1.1, when
 * its reading depends on the character put in for a reference (readXml).
 * @param {Reading} reading
 * @returns {{ state: "ok", facts: HeaderFacts } | { state: "error", error: { message: string, line: number, column: number } } | { state: "unchecked", why: string }}
 */
export function verdictOf(reading) {
  // Under a declared 1.1 the written characters 1.1 forbids are already among the errors (readXml).
  if (reading.wellFormed) return { state: "ok", facts: reading.facts };
  const [first] = reading.messages.filter((m) => m.level > WARNING);
  // libxml2 stops at a limit, or reads on only to report what the limit cut off, so nothing after it is a finding.
  if (isLimit(first)) return { state: "unchecked", why: limitReason(first) };
  if (reading.unchecked) return { state: "unchecked", why: reading.unchecked };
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
