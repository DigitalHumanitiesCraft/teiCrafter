// Generic TEI reading: well-formedness, header facts and page breaks. Nothing
// here knows about a particular edition; its specifics live in the edition.

import { decodeValue } from "./lib/escape.js";
import { t } from "./labels.js";

const TEI_NS = "http://www.tei-c.org/ns/1.0";

/**
 * @typedef {{ message: string, line: number, column: number }} XmlError
 * @param {string} text
 * @returns {{ doc: Document | null, error: XmlError | null }}
 */
export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const err = doc.querySelector("parsererror");
  if (!err) return { doc, error: null };
  // Chromium wraps the message in boilerplate and puts it in a child <div>;
  // Firefox puts it directly in the parsererror element.
  const message = ((err.querySelector("div") ?? err).textContent ?? "").trim().split("\n")[0];
  const pos =
    message.match(/line (\d+) at column (\d+)/i) ?? (err.textContent ?? "").match(/Line Number (\d+), Column (\d+)/i);
  return { doc: null, error: { message, line: Number(pos?.[1] ?? 0), column: Number(pos?.[2] ?? 0) } };
}

/**
 * The facts of a document as the check worker reads them (js/wellformed.js):
 * title and idnos from the fileDesc of the first teiHeader, since an idno or
 * a title in the body names another work, and the pages of the whole text.
 * @param {Document} doc
 * @returns {{ title: string, idnos: Record<string, string>, pageCount: number }}
 */
export function documentFacts(doc) {
  const header = doc.getElementsByTagNameNS(TEI_NS, "teiHeader")[0];
  const fileDesc = header ? [...header.children].find((c) => c.namespaceURI === TEI_NS && c.localName === "fileDesc") : undefined;
  const title = fileDesc?.getElementsByTagNameNS(TEI_NS, "title")[0]?.textContent.trim() ?? "";
  /** @type {Record<string, string>} */
  const idnos = {};
  for (const el of fileDesc?.getElementsByTagNameNS(TEI_NS, "idno") ?? []) {
    idnos[el.getAttribute("type") ?? ""] = el.textContent.trim();
  }
  const pageCount = doc.getElementsByTagNameNS(TEI_NS, "pb").length;
  return { title, idnos, pageCount };
}

/** Whether a character ends an XML element name in a start or end tag. @param {string | undefined} ch */
const isNameEnd = (ch) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "/" || ch === ">";

/**
 * Advances past the ">" of a start tag starting after its name, skipping
 * quoted attribute values so ">" inside quotes does not close the tag early.
 * @param {string} text @param {number} from
 * @returns {{ end: number, empty: boolean }}
 */
function skipTagEnd(text, from) {
  let quote = "";
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return { end: i + 1, empty: i > from && text[i - 1] === "/" };
    }
  }
  return { end: text.length, empty: false };
}

/**
 * Offset where work starts in a document: inside the first whole-name `root`
 * element, at the first whole-name `<${pageBreak}` outside comments, PIs and
 * CDATA sections, else at the start of `root` content, else -1 when `root` is
 * absent.
 * @param {string} text
 * @param {{ root?: string, pageBreak?: string }} [options]
 * @returns {number}
 */
export function caretStart(text, { root = "body", pageBreak = "pb" } = {}) {
  if (!root) return -1;
  const openRoot = `<${root}`;
  const closeRoot = `</${root}`;
  const openPb = pageBreak ? `<${pageBreak}` : "";
  let rootContent = -1;
  let depth = 0;
  for (let i = 0; i < text.length; ) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    const c1 = text.charCodeAt(lt + 1);
    if (c1 === 33) {
      if (text.startsWith("<!--", lt)) {
        const close = text.indexOf("-->", lt + 4);
        i = close < 0 ? text.length : close + 3;
        continue;
      }
      if (text.startsWith("<![CDATA[", lt)) {
        const close = text.indexOf("]]>", lt + 9);
        i = close < 0 ? text.length : close + 3;
        continue;
      }
    } else if (c1 === 63) {
      const close = text.indexOf("?>", lt + 2);
      i = close < 0 ? text.length : close + 2;
      continue;
    } else if (c1 === 47) {
      if (depth > 0 && text.startsWith(closeRoot, lt) && isNameEnd(text[lt + closeRoot.length])) {
        depth--;
        if (depth === 0) break;
      }
      i = lt + 2;
      continue;
    }
    if (depth > 0 && openPb && text.startsWith(openPb, lt) && isNameEnd(text[lt + openPb.length])) {
      return lt;
    }
    if (text.startsWith(openRoot, lt) && isNameEnd(text[lt + openRoot.length])) {
      const { end, empty } = skipTagEnd(text, lt + openRoot.length);
      if (rootContent < 0) {
        if (empty) return lt;
        rootContent = end;
        depth = 1;
      } else if (!empty) {
        depth++;
      }
      i = end;
      continue;
    }
    i = lt + 1;
  }
  return rootContent;
}

/**
 * Comment, CDATA and PI spans recorded for full-document `pageStarts` results,
 * so `mapPageStarts` can tell in O(edit) whether an edit touches or lies inside
 * a quiet construct without reading the whole document.
 * @type {WeakMap<number[], { from: number, to: number }[]>}
 */
const quietByStarts = new WeakMap();

/** Comment, CDATA and processing-instruction delimiters that change quiet state. */
const QUIET_DELIMITERS = /<!--|-->|<!\[CDATA\[|\]\]>|<\?|\?>/;
/** Longest delimiter length ("<![CDATA["), used as boundary margin around edits. */
const DELIMITER_MARGIN = 9;

/**
 * Sorted offsets of whole-name `<${pageBreak}` start tags in `[from, to)`
 * outside comments, CDATA sections and processing instructions.
 * @param {string} text @param {string} [pageBreak] @param {number} [from] @param {number} [to]
 * @returns {number[]}
 */
export function pageStarts(text, pageBreak = "pb", from = 0, to = text.length) {
  if (!pageBreak) return [];
  const open = `<${pageBreak}`;
  const len = open.length;
  const end = Math.min(to, text.length);
  const full = from === 0 && end === text.length;
  /** @type {number[]} */
  const out = [];
  /** @type {{ from: number, to: number }[]} */
  const quiet = [];
  for (let i = Math.max(0, from); i < end; ) {
    const lt = text.indexOf("<", i);
    if (lt < 0 || lt >= end) break;
    const c1 = text.charCodeAt(lt + 1);
    if (c1 === 33) {
      if (text.startsWith("<!--", lt)) {
        const close = text.indexOf("-->", lt + 4);
        i = close < 0 ? end : close + 3;
        if (full) quiet.push({ from: lt, to: i });
        continue;
      }
      if (text.startsWith("<![CDATA[", lt)) {
        const close = text.indexOf("]]>", lt + 9);
        i = close < 0 ? end : close + 3;
        if (full) quiet.push({ from: lt, to: i });
        continue;
      }
    } else if (c1 === 63) {
      const close = text.indexOf("?>", lt + 2);
      i = close < 0 ? end : close + 2;
      if (full) quiet.push({ from: lt, to: i });
      continue;
    }
    if (text.startsWith(open, lt) && isNameEnd(text[lt + len])) out.push(lt);
    i = lt + 1;
  }
  if (full) quietByStarts.set(out, quiet);
  return out;
}

/**
 * Page index (0-based) of an offset among sorted page-break start offsets:
 * the number of page breaks at or before `offset`, minus one (clamped to 0).
 * @param {number[]} starts @param {number} offset
 * @returns {number}
 */
export function pageIndexAt(starts, offset) {
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

/**
 * Incremental O(edit) update of page-break start offsets across a CodeMirror
 * ChangeSet: maps untouched offsets through `changes` and rescans only
 * `[fromB - margin, toB + margin]` via `doc.sliceString`. Falls back to a full
 * `pageStarts` scan whenever an edit touches or lies inside a comment, CDATA
 * section or processing instruction, or introduces one of their delimiters.
 * @param {number[]} starts sorted offsets before the edit
 * @param {{ iterChangedRanges(f: (fromA: number, toA: number, fromB: number, toB: number) => void): void, mapPos(pos: number, assoc?: number): number }} changes
 * @param {{ length: number, sliceString(from: number, to: number): string }} doc document after the edit
 * @param {string} [pageBreak]
 * @returns {number[]}
 */
export function mapPageStarts(starts, changes, doc, pageBreak = "pb") {
  if (!pageBreak) return [];
  const head = pageBreak.length + 1;
  /** @type {{ fromA: number, toA: number, fromB: number, toB: number }[]} */
  const ranges = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => ranges.push({ fromA, toA, fromB, toB }));
  if (!ranges.length) return starts;
  const prevQuiet = quietByStarts.get(starts);
  if (!prevQuiet) return pageStarts(doc.sliceString(0, doc.length), pageBreak);
  // Any change overlapping a known comment/CDATA/PI (or whose rescan window reaches into one) falls back to a full scan.
  if (prevQuiet.length) {
    let qi = 0;
    for (const r of ranges) {
      while (qi < prevQuiet.length && prevQuiet[qi].to < r.fromA - head) qi++;
      if (qi < prevQuiet.length && prevQuiet[qi].from <= r.toA) {
        return pageStarts(doc.sliceString(0, doc.length), pageBreak);
      }
    }
  }
  // Any change that introduces or completes a comment, CDATA or PI delimiter falls back to a full scan.
  for (const r of ranges) {
    const around = doc.sliceString(Math.max(0, r.fromB - DELIMITER_MARGIN), Math.min(doc.length, r.toB + DELIMITER_MARGIN));
    if (QUIET_DELIMITERS.test(around)) {
      return pageStarts(doc.sliceString(0, doc.length), pageBreak);
    }
  }
  /** @type {number[]} */
  const out = [];
  let j = 0;
  for (const s of starts) {
    while (j < ranges.length && ranges[j].toA <= s) j++;
    if (j < ranges.length && ranges[j].fromA - head <= s) continue;
    out.push(changes.mapPos(s, 1));
  }
  /** @type {{ from: number, to: number }[]} */
  const windows = [];
  for (const r of ranges) {
    const from = Math.max(0, r.fromB - head);
    const last = windows.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, r.toB);
    else windows.push({ from, to: r.toB });
  }
  for (const w of windows) {
    if (w.to <= w.from) continue;
    const slice = doc.sliceString(w.from, Math.min(doc.length, w.to + head));
    for (const at of pageStarts(slice, pageBreak, 0, w.to - w.from)) out.push(w.from + at);
  }
  out.sort((a, b) => a - b);
  const next = out.filter((s, i) => i === 0 || s !== out[i - 1]);
  const nextQuiet = prevQuiet.length ? prevQuiet.map((q) => ({ from: changes.mapPos(q.from, 1), to: changes.mapPos(q.to, 1) })) : prevQuiet;
  quietByStarts.set(next, nextQuiet);
  return next;
}

/**
 * Page index (0-based) of a caret offset in the raw source: the number of
 * page-break tags at or before it, minus one. Works on text, so it also
 * follows the caret while the document is temporarily not well-formed.
 * @param {string} text
 * @param {number} offset
 * @param {string} [pageBreak]
 */
export function pageAtOffset(text, offset, pageBreak = "pb") {
  return pageIndexAt(pageStarts(text, pageBreak, 0, offset + 1), offset);
}

const XML_WS = /[\t\n\r ]+/;
const XML_ENTITIES = /** @type {Record<string, string>} */ ({ amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' });
/** Shared empty namespace map for the document root context. @type {Map<string, string>} */
const EMPTY_NS = new Map();

/** @param {number} c */
const isXmlWs = (c) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
/** @param {number} c */
const isTagNameEnd = (c) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x2f || c === 0x3e;

/** Decodes predefined XML entities and numeric character references in an unquoted attribute value. @param {string} raw */
function attributeValue(raw) {
  if (!raw.includes("&")) return raw;
  return raw.replace(/&(amp|apos|gt|lt|quot|#x[\da-fA-F]+|#\d+);/g, (match, name) => {
    if (name[0] !== "#") return XML_ENTITIES[name];
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/**
 * Advances past a `<!DOCTYPE ...>` declaration starting at `at`, including its
 * quoted literals and `[...]` internal subset with comments and PIs.
 * @param {string} text @param {number} at
 */
function skipDoctype(text, at) {
  let subset = false;
  const len = text.length;
  for (let i = at + 9; i < len; ) {
    const c = text.charCodeAt(i);
    if (subset && c === 0x3c) {
      if (text.startsWith("<!--", i)) {
        const close = text.indexOf("-->", i + 4);
        if (close < 0) return len;
        i = close + 3;
        continue;
      }
      if (text.startsWith("<?", i)) {
        const close = text.indexOf("?>", i + 2);
        if (close < 0) return len;
        i = close + 2;
        continue;
      }
    }
    if (c === 0x22 || c === 0x27) {
      const close = text.indexOf(c === 0x22 ? '"' : "'", i + 1);
      if (close < 0) return len;
      i = close + 1;
    } else {
      if (!subset && c === 0x3e) return i + 1;
      if (c === 0x5b) subset = true;
      else if (c === 0x5d) subset = false;
      i++;
    }
  }
  return len;
}

/**
 * The elements with xml:id of a text and the pointers of its TEI elements in
 * @facs, @resp and @ref, read in a single pass. An identifier is of the kind
 * "surface" or "zone" inside facsimile, "resp" for a respStmt of the
 * titleStmt, and "" for any other element or one declared twice.
 * @param {string} text
 */
function readPointers(text) {
  const len = text.length;
  /** @type {{ rawName: string, namespaces: Map<string, string>, local: string, header: boolean, facsimile: boolean }[]} */
  const contexts = [];
  /** @type {Map<string, string>} */
  const ids = new Map();
  /** @type {{ local: string, attr: string, value: string, offset: number }[]} */
  const pointers = [];

  // Amortized O(n) cursors skip attribute parsing on tags without relevant names.
  let nextXmlns = text.indexOf("xmlns");
  let nextXmlId = text.indexOf("xml:id");
  let nextFacs = text.indexOf("facs");
  let nextResp = text.indexOf("resp");
  let nextRef = text.indexOf("ref");

  for (let i = 0; i < len; ) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    const c1 = text.charCodeAt(lt + 1);
    if (c1 === 0x21) {
      if (text.startsWith("<!--", lt)) {
        const close = text.indexOf("-->", lt + 4);
        i = close < 0 ? len : close + 3;
        continue;
      }
      if (text.startsWith("<![CDATA[", lt)) {
        const close = text.indexOf("]]>", lt + 9);
        i = close < 0 ? len : close + 3;
        continue;
      }
      if (text.startsWith("<!DOCTYPE", lt) && isXmlWs(text.charCodeAt(lt + 9))) {
        i = skipDoctype(text, lt);
        continue;
      }
      i = skipTagEnd(text, lt + 2).end;
      continue;
    }
    if (c1 === 0x3f) {
      const close = text.indexOf("?>", lt + 2);
      i = close < 0 ? len : close + 2;
      continue;
    }
    if (c1 === 0x2f) {
      let nameEnd = lt + 2;
      while (nameEnd < len && !isTagNameEnd(text.charCodeAt(nameEnd))) nameEnd++;
      const gt = text.indexOf(">", nameEnd);
      i = gt < 0 ? len : gt + 1;
      if (contexts.length) {
        const endName = text.slice(lt + 2, nameEnd);
        if (contexts[contexts.length - 1].rawName === endName) {
          contexts.pop();
        } else {
          for (let k = contexts.length - 2; k >= 0; k--) {
            if (contexts[k].rawName === endName) {
              contexts.length = k;
              break;
            }
          }
        }
      }
      continue;
    }

    let nameEnd = lt + 1;
    while (nameEnd < len && !isTagNameEnd(text.charCodeAt(nameEnd))) nameEnd++;
    if (nameEnd === lt + 1) {
      i = lt + 1;
      continue;
    }

    let pos = nameEnd;
    let empty = false;
    let attrEnd = nameEnd;
    const afterName = text.charCodeAt(nameEnd);
    if (afterName === 0x3e) {
      pos = nameEnd + 1;
    } else if (afterName === 0x2f && text.charCodeAt(nameEnd + 1) === 0x3e) {
      empty = true;
      pos = nameEnd + 2;
    } else {
      let quote = 0;
      let closed = false;
      while (pos < len) {
        const c = text.charCodeAt(pos);
        if (quote) {
          if (c === quote) quote = 0;
        } else if (c === 0x22 || c === 0x27) {
          quote = c;
        } else if (c === 0x3e) {
          empty = text.charCodeAt(pos - 1) === 0x2f;
          closed = true;
          pos++;
          break;
        }
        pos++;
      }
      attrEnd = closed ? (empty ? pos - 2 : pos - 1) : len;
    }
    i = pos;

    const parent = contexts.length ? contexts[contexts.length - 1] : undefined;
    const parentNamespaces = parent ? parent.namespaces : EMPTY_NS;
    let namespaces = parentNamespaces;
    let xmlId = "";
    let facsVal = "";
    let facsOff = -1;
    let respVal = "";
    let respOff = -1;
    let refVal = "";
    let refOff = -1;

    if (attrEnd > nameEnd) {
      if (nextXmlns >= 0 && nextXmlns < nameEnd) nextXmlns = text.indexOf("xmlns", nameEnd);
      if (nextXmlId >= 0 && nextXmlId < nameEnd) nextXmlId = text.indexOf("xml:id", nameEnd);
      if (nextFacs >= 0 && nextFacs < nameEnd) nextFacs = text.indexOf("facs", nameEnd);
      if (nextResp >= 0 && nextResp < nameEnd) nextResp = text.indexOf("resp", nameEnd);
      if (nextRef >= 0 && nextRef < nameEnd) nextRef = text.indexOf("ref", nameEnd);

      if (
        (nextXmlns >= 0 && nextXmlns < attrEnd) ||
        (nextXmlId >= 0 && nextXmlId < attrEnd) ||
        (nextFacs >= 0 && nextFacs < attrEnd) ||
        (nextResp >= 0 && nextResp < attrEnd) ||
        (nextRef >= 0 && nextRef < attrEnd)
      ) {
        let a = nameEnd;
        while (a < attrEnd) {
          while (a < attrEnd && isXmlWs(text.charCodeAt(a))) a++;
          if (a >= attrEnd) break;
          const attrFrom = a;
          while (a < attrEnd) {
            const ch = text.charCodeAt(a);
            if (ch === 0x3d || isXmlWs(ch)) break;
            a++;
          }
          const attrTo = a;
          while (a < attrEnd && isXmlWs(text.charCodeAt(a))) a++;
          if (a >= attrEnd || text.charCodeAt(a) !== 0x3d) continue;
          a++;
          while (a < attrEnd && isXmlWs(text.charCodeAt(a))) a++;
          if (a >= attrEnd) break;
          const q = text.charCodeAt(a);
          if (q !== 0x22 && q !== 0x27) continue;
          const valFrom = a + 1;
          const valTo = text.indexOf(q === 0x22 ? '"' : "'", valFrom);
          if (valTo < 0 || valTo > attrEnd) break;
          a = valTo + 1;

          const nLen = attrTo - attrFrom;
          const first = text.charCodeAt(attrFrom);
          if (first === 0x78) {
            if (nLen === 6 && text.startsWith("xml:id", attrFrom)) {
              xmlId = attributeValue(text.slice(valFrom, valTo));
            } else if (nLen === 5 && text.startsWith("xmlns", attrFrom)) {
              if (namespaces === parentNamespaces) namespaces = new Map(namespaces);
              namespaces.set("", attributeValue(text.slice(valFrom, valTo)));
            } else if (nLen > 6 && text.startsWith("xmlns:", attrFrom)) {
              if (namespaces === parentNamespaces) namespaces = new Map(namespaces);
              namespaces.set(text.slice(attrFrom + 6, attrTo), attributeValue(text.slice(valFrom, valTo)));
            }
          } else if (nLen === 4) {
            if (first === 0x66 && text.startsWith("facs", attrFrom)) {
              facsVal = attributeValue(text.slice(valFrom, valTo));
              facsOff = attrFrom;
            } else if (first === 0x72 && text.startsWith("resp", attrFrom)) {
              respVal = attributeValue(text.slice(valFrom, valTo));
              respOff = attrFrom;
            }
          } else if (nLen === 3 && first === 0x72 && text.startsWith("ref", attrFrom)) {
            refVal = attributeValue(text.slice(valFrom, valTo));
            refOff = attrFrom;
          }
        }
      }
    }

    const rawName = text.slice(lt + 1, nameEnd);
    const colon = rawName.indexOf(":");
    const prefix = colon < 0 ? "" : rawName.slice(0, colon);
    const local = namespaces.get(prefix) === TEI_NS ? (colon < 0 ? rawName : rawName.slice(colon + 1)) : "";
    const header = local === "teiHeader" || !!parent?.header;
    const facsimile = local === "facsimile" || !!parent?.facsimile;

    if (!empty) contexts.push({ rawName, namespaces, local, header, facsimile });

    if (xmlId) {
      const kind = facsimile && (local === "surface" || local === "zone") ? local
        : header && local === "respStmt" && parent?.local === "titleStmt" ? "resp" : "";
      ids.set(xmlId, ids.has(xmlId) ? "" : kind);
    }
    if (!local) continue;
    if (facsOff >= 0) pointers.push({ local, attr: "facs", value: facsVal, offset: facsOff });
    if (respOff >= 0) pointers.push({ local, attr: "resp", value: respVal, offset: respOff });
    if (refOff >= 0) pointers.push({ local, attr: "ref", value: refVal, offset: refOff });
  }
  return { ids, pointers };
}

/**
 * The identifiers another document offers as targets of pointers, with their
 * kind as referenceProblems reads them, such as the surfaces and zones of a
 * facsimile kept in a file of its own.
 * @param {string} text a well-formed document
 * @returns {Map<string, string>}
 */
export const pointerTargets = (text) => readPointers(text).ids;

/**
 * @typedef {(pointer: string, where: { element: string, attribute: string }) => boolean} ExternalRule
 *   whether a pointer that names nothing in the open document leads into another document of the edition
 * @typedef {{ external?: ExternalRule | null, targets?: Map<string, string> | null }} ReferenceOptions
 *   `targets` are the identifiers of the other documents that are known (pointerTargets);
 *   where they are given, a pointer the rule places outside must resolve among them by the
 *   identifier after its #, and they resolve no other pointer
 */

/**
 * @typedef {{ kind: "problem", key: string, message: string, severity: "error" | "warning" | "info", line: number, column: number }
 *   | { kind: "pbFacs", value: string, token: string, line: number, column: number }
 *   | { kind: "check", local: string, attr: string, line: number, column: number, tokens: [string, boolean][] }} ReferenceEntry
 */

/**
 * Parses TEI pointers and resolves all local targets off the main thread.
 * Returns only already-known local findings and pointers whose targets are not
 * local xml:ids, so the main thread can finish resolution against an edition's
 * `externalTargets` predicate and companion targets without parsing XML.
 * @param {string} text
 * @returns {ReferenceEntry[]}
 */
export function scanReferences(text) {
  if (!/\b(?:facs|resp|ref)\s*=/.test(text)) return [];
  const { ids, pointers } = readPointers(text);
  /** @type {ReferenceEntry[]} */
  const entries = [];
  let line = 1;
  let lineStart = 0;
  const breaks = /\r\n|\r|\n/g;
  let next = breaks.exec(text);
  const place = (/** @type {number} */ offset) => {
    while (next && next.index < offset) {
      line++;
      lineStart = next.index + next[0].length;
      next = breaks.exec(text);
    }
    return { line, column: offset - lineStart + 1 };
  };
  for (const { local, attr, value, offset } of pointers.sort((a, b) => a.offset - b.offset)) {
    const tokens = value.split(XML_WS).filter(Boolean);
    if (attr === "ref") {
      if (!tokens.length) entries.push({ kind: "problem", key: JSON.stringify([local, attr, ""]), message: t("references.emptyRef"), severity: "warning", ...place(offset) });
      continue;
    }
    if (attr === "facs" && local === "pb") {
      if (tokens.length !== 1) {
        entries.push({ kind: "problem", key: JSON.stringify([local, attr, value]), message: t("references.pbFacs"), severity: "error", ...place(offset) });
        continue;
      }
      if (!tokens[0].startsWith("#")) {
        entries.push({ kind: "pbFacs", value, token: tokens[0], ...place(offset) });
        continue;
      }
    }
    const allowed = attr === "resp" ? ["resp"] : local === "pb" ? ["surface"] : ["surface", "zone"];
    /** @type {[string, boolean][]} */
    const kept = [];
    let hasUnknown = false;
    for (const token of new Set(tokens)) {
      const id = token.startsWith("#") ? token.slice(1) : null;
      const kind = id !== null && ids.has(id) ? ids.get(id) : undefined;
      if (kind !== undefined) {
        if (!allowed.includes(kind)) kept.push([token, false]);
      } else {
        hasUnknown = true;
        kept.push([token, true]);
      }
    }
    if (!kept.length) continue;
    if (!hasUnknown) {
      const names = kept.map(([tok]) => tok).join(", ");
      const target = attr === "resp" ? "references.noRole" : local === "pb" ? "references.noSurface" : "references.noZone";
      entries.push({ kind: "problem", key: JSON.stringify([local, attr, names]), message: t(target, { attribute: attr, names }), severity: "error", ...place(offset) });
    } else {
      entries.push({ kind: "check", local, attr, tokens: kept, ...place(offset) });
    }
  }
  return entries;
}

/**
 * Finishes resolving the entries produced by `scanReferences` against the
 * edition's `external` predicate and companion `targets`.
 * @param {ReferenceEntry[]} entries @param {ReferenceOptions} [options]
 * @returns {{ key: string, message: string, line: number, column: number, severity: "error" | "warning" | "info" }[]}
 */
export function resolveReferences(entries, { external = null, targets = null } = {}) {
  // Only a plain true counts, so a rule that answers with a promise hides no error.
  const outside = (/** @type {string} */ pointer, /** @type {{ element: string, attribute: string }} */ where) => external?.(pointer, where) === true;
  /** @type {{ key: string, message: string, line: number, column: number, severity: "error" | "warning" | "info" }[]} */
  const problems = [];
  /** The finding for the pointers that were not checked, made at the first of them. @type {{ message: string } | null} */
  let unchecked = null;
  const notChecked = [];
  const addProblem = (/** @type {string} */ local, /** @type {string} */ attr, /** @type {string} */ token, /** @type {number} */ line, /** @type {number} */ column, /** @type {string} */ message, /** @type {"error" | "warning" | "info"} */ severity) => {
    // One finding stands for every pointer that was not checked, so its key holds while their number changes.
    const key = JSON.stringify(local === "external" ? ["external"] : [local, attr, token]);
    return problems.push({ key, message, severity, line, column }) - 1;
  };
  for (const entry of entries) {
    if (entry.kind === "problem") {
      problems.push({ key: entry.key, message: entry.message, severity: entry.severity, line: entry.line, column: entry.column });
      continue;
    }
    if (entry.kind === "pbFacs") {
      const where = { element: "pb", attribute: "facs" };
      if (!outside(entry.token, where)) {
        addProblem("pb", "facs", entry.value, entry.line, entry.column, t("references.pbFacs"), "error");
        continue;
      }
      if (targets) {
        const other = entry.token.includes("#") ? targets.get(entry.token.slice(entry.token.indexOf("#") + 1)) : undefined;
        if (other !== "surface") addProblem("pb", "facs", entry.token, entry.line, entry.column, t("references.noSurface", { attribute: "facs", names: entry.token }), "error");
      } else {
        if (!unchecked) unchecked = problems[addProblem("external", "", "", entry.line, entry.column, "", "info")];
        notChecked.push(entry.token);
      }
      continue;
    }
    const { local, attr, line, column, tokens } = entry;
    const where = { element: local, attribute: attr };
    const allowed = attr === "resp" ? ["resp"] : local === "pb" ? ["surface"] : ["surface", "zone"];
    const invalid = [];
    for (const [token, unknown] of tokens) {
      if (!unknown) {
        invalid.push(token);
      } else if (outside(token, where)) {
        // Where the other documents are known, the pointer is checked among them by the identifier after its #.
        if (targets) {
          const other = token.includes("#") ? targets.get(token.slice(token.indexOf("#") + 1)) : undefined;
          if (other === undefined || !allowed.includes(other)) invalid.push(token);
        } else {
          if (!unchecked) unchecked = problems[addProblem("external", "", "", line, column, "", "info")];
          notChecked.push(token);
        }
      } else if (token.startsWith("#") || attr === "resp") {
        invalid.push(token);
      }
    }
    if (invalid.length) {
      const names = invalid.join(", ");
      const target = attr === "resp" ? "references.noRole" : local === "pb" ? "references.noSurface" : "references.noZone";
      addProblem(local, attr, names, line, column, t(target, { attribute: attr, names }), "error");
    }
  }
  if (unchecked) unchecked.message = t("references.external", { count: notChecked.length, first: notChecked[0] });
  return problems;
}

/**
 * Local TEI pointers with positions from the single-pass XML tag walker.
 * The caller first checks well-formedness. Responsibility and page changes
 * use local targets. Other facsimile URIs and authority references are not dereferenced.
 * A pointer the edition places in another document, while that document is
 * not known, is not checked: all of them together are one finding of the
 * severity "info" at the first, which counts as no open work.
 * @param {string} text @param {ReferenceOptions} [options]
 * @returns {{ key: string, message: string, line: number, column: number, severity: "error" | "warning" | "info" }[]}
 */
export function referenceProblems(text, options = {}) {
  return resolveReferences(scanReferences(text), options);
}

/** Mark which findings were present in the opened copy, including repeated pointers. */
export function labelReferenceProblems(problems, initial) {
  const remaining = new Map();
  for (const { key } of initial) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  return problems.map((problem) => {
    const count = remaining.get(problem.key) ?? 0;
    if (count) remaining.set(problem.key, count - 1);
    const origin = count ? t("references.inherited") : t("references.added");
    return { ...problem, inherited: count > 0, message: problem.message + " " + origin };
  }).sort((a, b) => Number(a.inherited) - Number(b.inherited));
}

/** The attribute values of a text; a value that is none only keeps a mark that could go. */
const VALUES = /=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
const percentDecoded = (/** @type {string} */ pointer) => {
  try {
    return decodeURIComponent(pointer);
  } catch {
    // A % that starts no escape stands for itself.
    return pointer;
  }
};

/**
 * Whether the source points to an xml:id: as `#id` in a list of pointers,
 * also percent-encoded or with character references, or as an argument of a
 * pointer scheme such as `#range(a,b)`. Where it is unclear whether an
 * argument names an id, it counts, since the answer keeps a mark from being
 * removed.
 * @param {string} text @param {string} id
 */
export function pointsTo(text, id) {
  for (const [, double, single] of text.matchAll(VALUES)) {
    const value = decodeValue(double ?? single);
    if (!value.includes("#")) continue;
    const pointers = value.split(/\s+/).map(percentDecoded);
    if (pointers.some((p) => p.includes("#") && p.slice(p.indexOf("#") + 1) === id)) return true;
    if (/#[A-Za-z][\w-]*\(/.test(value) && pointers.join(" ").split(/[\s,()'"/@=[\]#]+/).includes(id)) return true;
  }
  return false;
}
