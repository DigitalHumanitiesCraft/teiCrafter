// Well-formedness as libxml2 reads it, for the check worker and its tests.
// libxml2-wasm turns every message of the parser into an exception, warnings
// included, and keeps neither level nor code. This module parses through the
// library's own low-level functions instead, so a warning stays a warning and
// a limit of the parser is recognised by its code, never by text that a
// document can put into a message alone.
import { list, t } from "./labels.js";


/** @typedef {{ level: number, code: number, message: string, line: number, column: number }} XmlMessage */
/** @typedef {{ title: string, idnos: Record<string, string>, pageCount: number, status: string }} HeaderFacts */
/** @typedef {{ wellFormed: true, facts: HeaderFacts, messages: XmlMessage[] } | { wellFormed: false, messages: XmlMessage[], unchecked?: string }} Reading */

const TEI = { t: "http://www.tei-c.org/ns/1.0" };

/** libxml2's xmlErrorLevel: 1 warning, 2 error, 3 fatal error. */
const WARNING = 1;
/**
 * Codes that only ever mean a limit of libxml2, as measured in the vendored
 * build under XML_PARSE_HUGE: XML_ERR_NO_MEMORY (2), XML_ERR_RESOURCE_LIMIT
 * (114: nesting depth beyond 2048, a text node, attribute value, processing
 * instruction, CDATA section or namespace name beyond 1 000 000 000
 * characters, and entity nesting beyond 40 or amplification) and
 * XML_ERR_NAME_TOO_LONG (110: an element, attribute, entity or processing
 * instruction name beyond 10 000 000 characters).
 */
const LIMIT_CODES = new Set([2, 110, 114]);
/** A code that also names a real fault, a limit only with exactly this message: a comment beyond 1 000 000 000 characters. */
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
/** The same production, read at one offset. */
const ONE_REF = /&#(?:x([0-9a-fA-F]+)|([0-9]+));/y;
/** [70] EntityDecl after '<!ENTITY': S ('%' S)? Name S, with [3] S as 1.0 writes it; readXml reads a line end of 1.1 as a space before. */
const ENTITY_HEAD = /[ \t\r\n]+(?:(%)[ \t\r\n]+)?([^ \t\r\n"'%>]+)[ \t\r\n]*/y;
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
  if (!DECLARES_11.test(text)) {
    const reading = await parse(text);
    // Only a character reference can be such a fault here; the entities matter under 1.1 alone.
    const { fault } = text.includes("&#") ? readMarkup(text) : { fault: null };
    return fault ? withFault(reading, fault, false) : reading;
  }
  // XML 1.1 §2.11 ends a line at #x85 and #x2028 as well, which 1.0 reads as
  // characters that may not stand inside markup. Read as a space, which counts
  // as white space wherever a line end does, they keep the lines of the editor.
  // The XML declaration stays as it is: 1.1 makes them a fatal error there.
  const declaration = /^\uFEFF?<\?xml[^]*?\?>/.exec(text)?.[0].length ?? 0;
  const lines = text.slice(0, declaration) + text.slice(declaration).replace(/[\u0085\u2028]/g, " ");
  const { fault, entities } = readMarkup(lines);
  // A reference legal in 1.1 only is read as one to the tab, legal in both, of
  // the same length, so every line and column libxml2 names stays the one of
  // the text. Where §4.1 recognises no reference, in a comment, a processing
  // instruction, a CDATA section or a literal, the swap exchanges digits for
  // digits, which those places accept alike. A tab is white space and #x1 to
  // #x1F are not, so the tab is accepted wherever they are: an error of this
  // reading is an error in 1.1 as well, unless an entity is declared (below).
  let swapped = false;
  const tabbed = lines.replace(CHAR_REF, (ref, hex, dec) => {
    if (!only11(parseInt(hex ?? dec, hex ? 16 : 10))) return ref;
    swapped = true;
    return `&#${"9".padStart(ref.length - 3, "0")};`;
  });
  const reading = await parse(tabbed);
  // What the editor finds in the text itself is a fault of 1.1, whatever libxml2 reads around it.
  const found = earlier(writtenIn11(text), fault);
  if (found) return withFault(reading, found, entities.length > 0);
  // The replacement text of an entity is read by libxml2 alone, by the rules
  // of 1.0, and can hold what the swap never sees: "&#38;#1;" in an entity
  // value becomes the reference "&#1;" only there (§4.4.5 Included). In a
  // document that declares an entity, an error is therefore not decided. A
  // deliberate shortcut: the check does not expand entities to tell such an
  // error from any other. Upgrade path: read the replacement texts by 1.1.
  if (!reading.wellFormed) return entities.length ? undecided(reading, entities) : reading;
  if (!swapped || !entities.length) return reading;
  // Only in markup do the tab and #x1 to #x1F differ, and only an entity can
  // bring a reference into markup, as into a tag, where 1.1 forbids them
  // (§4.4.5, [40] STag). There "~" stands in for them, like them a Char of both
  // versions, neither white space nor part of a name, nor a PubidChar [13].
  const tilde = await parse(lines.replace(CHAR_REF, (ref, hex, dec) => (only11(parseInt(hex ?? dec, hex ? 16 : 10)) ? "&#126;" : ref)));
  return tilde.wellFormed ? reading : undecided(tilde, entities);
}

/**
 * A failed reading that a found fault comes first in: before every error from
 * its line on, where libxml2 may report the same character by the rules of
 * 1.0, or before all of them where nothing else of the reading is a finding.
 * @param {Reading} reading @param {XmlMessage} fault @param {boolean} first
 * @returns {Reading}
 */
function withFault(reading, fault, first) {
  const messages = [...reading.messages];
  const after = first ? 0 : messages.findIndex((m) => m.level > WARNING && m.line >= fault.line);
  messages.splice(after < 0 ? messages.length : after, 0, fault);
  return { wellFormed: false, messages };
}

/** The fault that stands first in the text. @param {XmlMessage | null} a @param {XmlMessage | null} b */
const earlier = (a, b) => (!a || !b ? a ?? b : a.line < b.line || (a.line === b.line && a.column <= b.column) ? a : b);

/**
 * A failed reading of a document of version 1.1 that declares entities, as
 * not checked, with a sentence that names them.
 * @param {Reading} reading @param {string[]} entities
 * @returns {Reading}
 */
function undecided(reading, entities) {
  const line = reading.messages.find((m) => m.level > WARNING)?.line ?? 0;
  const shown = entities.length > 4 ? [...entities.slice(0, 3), t("wellformed.moreEntities", { count: entities.length - 3 })] : entities;
  return {
    wellFormed: false,
    messages: reading.messages,
    unchecked: t("wellformed.version11", { count: shown.length, entities: list(shown), at: line ? t("wellformed.at", { line }) : "" }),
  };
}

/**
 * What the editor reads in the text itself, by the productions: the first
 * character reference to a character neither version allows where §4.1
 * recognises references, and the entities the internal subset declares, a
 * parameter entity with its "%". A reference counts in [43] content, in [10]
 * AttValue, also as a [60] default, and in [9] EntityValue, never in [15]
 * Comment, [16] PI, [20] CData, [11] SystemLiteral or [12] PubidLiteral.
 * @param {string} text
 * @returns {{ fault: XmlMessage | null, entities: string[] }}
 */
function readMarkup(text) {
  /** @type {XmlMessage | null} */
  let fault = null;
  /** @type {string[]} */
  const entities = [];
  // Every "&#" once, visited in text order as the reading moves forward.
  const refs = [];
  for (let k = text.indexOf("&#"); k >= 0; k = text.indexOf("&#", k + 2)) refs.push(k);
  let next = 0;
  const refsIn = (/** @type {number} */ from, /** @type {number} */ to) => {
    for (; next < refs.length && refs[next] < to && !fault; next++) {
      const k = refs[next];
      if (k < from) continue;
      ONE_REF.lastIndex = k;
      const m = ONE_REF.exec(text);
      if (!m || k + m[0].length > to) continue;
      const c = parseInt(m[1] ?? m[2], m[1] ? 16 : 10);
      if (isChar11(c)) continue;
      const message = c > 0x10ffff ? t("wellformed.referenceBeyond") : t("wellformed.reference", { point: codePoint(c) });
      fault = { ...placeOf(text, k), level: 3, code: OWN, message };
    }
  };
  const past = (/** @type {number} */ at, /** @type {string} */ end) => {
    const k = text.indexOf(end, at);
    return k < 0 ? text.length : k + end.length;
  };
  // The end of the literal whose quote stands at `at`.
  const literal = (/** @type {number} */ at) => past(at + 1, text[at]);
  // Up to the ">" of a declaration or a tag, with the content of each literal read for references or skipped.
  const markup = (/** @type {number} */ at, /** @type {boolean} */ values) => {
    for (let j = at; j < text.length; j++) {
      const c = text[j];
      if (c === ">") return j + 1;
      // A tag that never closed: the next markup begins here.
      if (c === "<") return j;
      if (c === '"' || c === "'") {
        const end = literal(j);
        if (values) refsIn(j + 1, end - 1);
        j = end - 1;
      }
    }
    return text.length;
  };
  const subset = (/** @type {number} */ at) => {
    for (let j = at; j < text.length; ) {
      if (text[j] === "]") return j + 1;
      if (text.startsWith("<!--", j)) j = past(j + 4, "-->");
      else if (text.startsWith("<?", j)) j = past(j + 2, "?>");
      else if (text.startsWith("<!ENTITY", j)) {
        // [70] EntityDecl: '<!ENTITY' S ('%' S)? Name S (EntityValue | ExternalID ...).
        ENTITY_HEAD.lastIndex = j + 8;
        const head = ENTITY_HEAD.exec(text);
        if (!head) j = markup(j + 8, false);
        else {
          entities.push(`${head[1] ? "%" : ""}${head[2]}`);
          const value = j + 8 + head[0].length;
          if (text[value] === '"' || text[value] === "'") {
            const end = literal(value);
            refsIn(value + 1, end - 1);
            j = markup(end, false);
          } else j = markup(value, false);
        }
      }
      // [52] AttlistDecl: each literal is a default, an AttValue.
      else if (text.startsWith("<!ATTLIST", j)) j = markup(j + 9, true);
      else if (text.startsWith("<!", j)) j = markup(j + 2, false);
      else j++;
    }
    return text.length;
  };
  for (let i = 0; i < text.length && !fault; ) {
    const lt = text.indexOf("<", i);
    refsIn(i, lt < 0 ? text.length : lt);
    if (lt < 0) break;
    if (text.startsWith("<!--", lt)) i = past(lt + 4, "-->");
    else if (text.startsWith("<?", lt)) i = past(lt + 2, "?>");
    else if (text.startsWith("<![CDATA[", lt)) i = past(lt + 9, "]]>");
    else if (text.startsWith("<!DOCTYPE", lt)) {
      // [28] doctypedecl: the literals of [75] ExternalID are skipped, the internal subset read.
      let j = lt + 9;
      for (; j < text.length && text[j] !== ">"; j++) {
        if (text[j] === '"' || text[j] === "'") j = literal(j) - 1;
        else if (text[j] === "[") j = subset(j + 1) - 1;
      }
      i = j + 1;
    } else i = markup(lt + 1, true);
  }
  return { fault, entities };
}

/** Line and column of an offset, as the editor counts them. @param {string} text @param {number} at */
function placeOf(text, at) {
  let line = 1;
  for (let k = text.indexOf("\n"); k >= 0 && k < at; k = text.indexOf("\n", k + 1)) line++;
  return { line, column: at - (text.lastIndexOf("\n", at - 1) + 1) + 1 };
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
    if (!isChar11(c)) return { ...at, message: t("wellformed.character", { point: codePoint(c) }) };
    if (isRestricted11(c)) return { ...at, message: t("wellformed.restricted", { point: codePoint(c), hex: c.toString(16).toUpperCase() }) };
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
    // XML_PARSE_SKIP_IDS keeps duplicate or non-NCName xml:id well-formed as
    // DOMParser does (schema validation still checks ID uniqueness); HUGE lifts
    // the nesting limit from 256 to 2048 and BIG_LINES keeps line numbers past 65535.
    const { XML_PARSE_NONET, XML_PARSE_HUGE, XML_PARSE_BIG_LINES, XML_PARSE_SKIP_IDS } = lib.ParseOption;
    const options = XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS;
    ptr = raw.xmlReadString(ctxt, text, null, "utf-8", options);
  } finally {
    raw.xmlFreeParserCtxt(ctxt);
  }
  if (!ptr || messages.some((m) => m.level > WARNING)) {
    if (ptr) raw.xmlFreeDoc(ptr);
    // No document and no message is a check that could not run, not a fault of the text.
    if (!messages.length) throw new Error(t("wellformed.silent"));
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
  if (!text.trim()) return { level: 3, code: OWN, message: t("wellformed.noElement"), line: 1, column: 1 };
  // The browser answers this at once where it can; the loop finds the place.
  if (/** @type {any} */ (text).isWellFormed?.()) return null;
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
        return { level: 3, code: OWN, message: t("wellformed.loneSurrogate", { point }), line, column: i - lineStart + 1 };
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
 * a document that declares an entity fails a reading and the editor found no
 * fault in the text itself (readXml).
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
  return { state: "error", error: { message: plainMessage(first), line: first.line, column: first.column } };
}

/**
 * The common faults libxml2 reports, each as a sentence of the interface that
 * says what is wrong; the line stands beside it in the status. Keyed by the
 * code and read from the message only for the names it holds.
 * @type {{ code: number, pattern: RegExp, say: (...parts: string[]) => string }[]}
 */
const SENTENCES = [
  { code: 76, pattern: /^Opening and ending tag mismatch: (\S+) line (\d+) and (\S+)$/, say: (open, line, close) => t("wellformed.mismatch", { open, line, close }) },
  { code: 77, pattern: /^Premature end of data in tag (\S+) line (\d+)$/, say: (open, line) => t("wellformed.premature", { open, line }) },
  { code: 26, pattern: /^Entity '([^']+)' not defined$/, say: (name) => t("wellformed.undeclared", { name }) },
  { code: 68, pattern: /^xmlParseEntityRef: no name$/, say: () => t("wellformed.ampNoName") },
  { code: 23, pattern: /^EntityRef: expecting ';'$/, say: () => t("wellformed.ampNoSemicolon") },
  { code: 68, pattern: /^StartTag: invalid element name$/, say: () => t("wellformed.ltNoTag") },
  { code: 38, pattern: /^Unescaped '<' not allowed in attributes values$/, say: () => t("wellformed.ltInAttribute") },
  { code: 42, pattern: /^Attribute (\S+) redefined$/, say: (name) => t("wellformed.attributeTwice", { name }) },
  { code: 5, pattern: /^Extra content at the end of the document$/, say: () => t("wellformed.extraContent") },
];

/**
 * A message of libxml2 as a sentence of the interface where it is a common
 * fault; any other keeps the parser's English text, framed as the parser's
 * message. The editor's own messages are in the interface language already
 * and pass unchanged.
 * @param {XmlMessage} m
 */
export function plainMessage(m) {
  if (m.code === OWN) return m.message;
  for (const s of SENTENCES) {
    const found = s.code === m.code ? s.pattern.exec(m.message) : null;
    if (found) return s.say(...found.slice(1));
  }
  return t("wellformed.parser", { message: m.message });
}

/** @param {XmlMessage} m */
const isLimit = (m) => LIMIT_CODES.has(m.code) || !!LIMIT_MESSAGES.get(m.code)?.test(m.message);

/** The reason a limit gives, in words a TEI editor understands. @param {XmlMessage} m */
function limitReason(m) {
  const at = m.line ? t("wellformed.at", { line: m.line }) : "";
  const rest = t("wellformed.rest");
  const depth = /^Excessive depth in document: (\d+),? use XML_PARSE_HUGE option$/.exec(m.message);
  if (depth) return `${t("wellformed.limitDepth", { depth: Number(depth[1]), at })} ${rest}`;
  if (m.code === 110) return `${t("wellformed.limitName", { limit: 10000000, at })} ${rest}`;
  if (m.code === 45) return `${t("wellformed.limitComment", { limit: 1000000000, at })} ${rest}`;
  if (m.code === 2) return `${t("wellformed.limitMemory", { at })} ${rest}`;
  return `${t("wellformed.limit", { at })} ${rest}`;
}
