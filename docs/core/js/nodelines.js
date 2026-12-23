// The line of a node of a document libxml2 parsed. libxml2 keeps the line of
// a node in 16 bits, so every node from line 65,535 on carries that number,
// and only a text node keeps its true line beside it (XML_PARSE_BIG_LINES).
// For the others the place comes from the text: elements, comments, CDATA
// sections and processing instructions stand in the tree in the order in
// which their markup stands in the text, so the nth of the one is the nth of the other.
// Every finding that names the line of a node asks here. Free of the DOM:
// the caller hands over the libxml2 runtime.

import { t } from "./labels.js";
import { doctypeEnd } from "./lib/xmlscan.js";

/** The number that stands for every line from itself on. */
const FULL = 0xffff;
/** libxml2's xmlElementType. */
const ELEMENT = 1;
const ATTRIBUTE = 2;
const TEXT = 3;
const CDATA = 4;
const PI = 7;
const COMMENT = 8;
const DOCUMENT = 9;
/**
 * Reads the markup of a well-formed text that makes nodes, piece by piece in
 * document order. The scanner of lib/xmlscan.js reads every name and value
 * for the places the editor writes to; here only the ends count, which takes
 * a fraction of its time on a long document.
 * @param {string} text
 * @returns {() => { type: number, to: number }} the type of the next node and
 *   the offset its markup ends at; type 0 after the last one
 */
function markupOf(text) {
  let to = 0;
  const past = (/** @type {number} */ from, /** @type {string} */ end) => {
    const at = text.indexOf(end, from);
    return at < 0 ? text.length : at + end.length;
  };
  /** The end of the tag that begins at `from`, a ">" inside a value passed over. @param {number} from */
  const tagEnd = (from) => {
    for (let i = from; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 0x3e) return i + 1;
      if (c === 0x22 || c === 0x27) i = past(i + 1, text[i]) - 1;
    }
    return text.length;
  };
  return () => {
    for (let from = text.indexOf("<", to); from >= 0; from = text.indexOf("<", to)) {
      const c = text.charCodeAt(from + 1);
      let type = 0;
      if (c === 0x2f) to = past(from, ">");
      else if (c === 0x3f) {
        to = past(from, "?>");
        // The XML declaration is no processing instruction.
        if (!/^<\?xml\s/.test(text.slice(from, from + 6))) type = PI;
      } else if (c !== 0x21) {
        to = tagEnd(from);
        type = ELEMENT;
      } else if (text.startsWith("<!--", from)) {
        to = past(from + 4, "-->");
        type = COMMENT;
      } else if (text.startsWith("<![CDATA[", from)) {
        to = past(from, "]]>");
        type = CDATA;
      } else {
        const end = doctypeEnd(text, from);
        to = end < 0 ? text.length : end;
      }
      if (type) return { type, to };
    }
    return { type: 0, to: text.length };
  };
}

/**
 * Reads the lines of the nodes of a document. The text is read a second time
 * only when a node beyond the limit is asked for, and then once for all.
 * @param {any} lib the libxml2-wasm module
 * @param {any} doc the document, parsed with XML_PARSE_BIG_LINES
 * @param {string} text the text it was parsed from
 * @returns {(node: number) => number} the line of the node at this address,
 *   counted from 1: of markup the line its tag or section ends in, as libxml2
 *   counts below the limit, of an attribute that of its element, and of the
 *   document that of its root; 0 where the line cannot be known
 */
export function nodeLines(lib, doc, text) {
  // A deliberate shortcut: the fields of the public struct xmlNode are read
  // through the library's accessor for the field `line` at offset 56, moved
  // to the offset asked for. Upgrade path: the accessors of the library once
  // it exposes them.
  const probe = new lib.XmlNode(0);
  const field = (/** @type {number} */ node, /** @type {number} */ offset) => {
    probe._nodePtr = node + offset - 56;
    return probe.line;
  };
  const type = (/** @type {number} */ node) => field(node, 4);
  const children = (/** @type {number} */ node) => field(node, 12);
  const parent = (/** @type {number} */ node) => field(node, 20);
  const next = (/** @type {number} */ node) => field(node, 24);
  /** The line in a text node beyond the limit. */
  const psvi = (/** @type {number} */ node) => field(node, 52);
  // The other half of these 32 bits belongs to another field.
  const stored = (/** @type {number} */ node) => field(node, 56) & FULL;

  /** @type {Map<number, number> | null} */
  let beyond = null;

  /** The line of each node beyond the limit, or an empty map where text and tree do not agree node by node. */
  function read() {
    /** @type {Map<number, number>} */
    const lines = new Map();
    const markup = markupOf(text);
    let line = 1;
    let counted = 0;
    const root = doc._ptr;
    for (let node = children(root); node && node !== root; ) {
      const kind = type(node);
      if (kind === ELEMENT || kind === COMMENT || kind === CDATA || kind === PI) {
        const { type: found, to } = markup();
        if (found !== kind) return new Map();
        if (stored(node) === FULL) {
          for (; ; line++) {
            const at = text.indexOf("\n", counted);
            if (at < 0 || at >= to) break;
            counted = at + 1;
          }
          lines.set(node, line);
        }
      }
      // Only an element has nodes of the text below it: a document type or an entity reference leads to declarations.
      const child = kind === ELEMENT ? children(node) : 0;
      if (child) node = child;
      else {
        while (node && node !== root && !next(node)) node = parent(node);
        if (node && node !== root) node = next(node);
      }
    }
    return markup().type ? new Map() : lines;
  }

  /** @param {number} node @returns {number} */
  const lineOf = (node) => {
    if (!node) return 0;
    const kind = type(node);
    if (kind === DOCUMENT) return lineOf(doc.root._nodePtr);
    if (kind === ATTRIBUTE) return lineOf(parent(node));
    const line = stored(node);
    // An entity reference carries no line of its own.
    if (!line) return kind === ELEMENT ? 0 : lineOf(parent(node));
    if (line < FULL) return line;
    if (kind === TEXT) return psvi(node);
    return (beyond ??= read()).get(node) ?? 0;
  };
  return lineOf;
}

/**
 * The message of a finding, which says so where its line is not known, since
 * nothing leads from it into the text.
 * @param {string} message @param {number} line
 */
export const withPlace = (message, line) => (line ? message : t("check.lineUnknown", { message }));
