// The companion documents a document names through XInclude, read from its
// text: which files it names, which element a companion begins with, and the
// document with its companions in place, as validation reads it. Pure
// functions on text through the scanner, free of the DOM, so the page and
// the unit tests read a document alike.

import { faultKey } from "./faults.js";
import { t } from "./labels.js";
import { decodeValue, escapeAttribute } from "./lib/escape.js";
import { attributeChange, readTag, scan } from "./lib/xmlscan.js";

export const XINCLUDE = "http://www.w3.org/2001/XInclude";

/**
 * Whether an href names a file beside the document: a bare file name ending
 * in .xml, without a folder, a scheme, a query, a fragment or a leading dot,
 * so a companion is never read from outside the folder of its document.
 * @param {string} href
 */
export const isBareName = (href) => /^(?!\.)[^/\\:?#%\0-\x1f\x7f]+\.xml$/i.test(href);

/** @param {string} name */
const localOf = (name) => name.slice(name.indexOf(":") + 1);

/**
 * Every xi:include of a text that names a whole XML file by a bare file name,
 * in document order, with the range of its element. An include with an
 * xpointer, with parse="text" or with an href that names no bare file is
 * listed in `refused` with its href. The namespace of a prefix is read from
 * the declarations of the tag and its ancestors. Where the scanner stops, the
 * includes before that place are given, with the reason.
 * @param {string} text
 * @returns {{ includes: { href: string, from: number, to: number }[], refused: string[], reason: string }}
 */
export function includesOf(text) {
  const { tokens, error } = scan(text);
  /** @type {{ href: string, from: number, to: number }[]} */
  const includes = [];
  /** @type {string[]} */
  const refused = [];
  /** The namespace bindings of each open element, innermost last. @type {Map<string, string>[]} */
  const scopes = [new Map()];
  /** The include whose end tag is still to come. @type {{ href: string, from: number, depth: number, ok: boolean } | null} */
  let open = null;
  for (const token of tokens) {
    if (token.kind === "end") {
      scopes.pop();
      if (open && scopes.length === open.depth) {
        if (open.ok) includes.push({ href: open.href, from: open.from, to: token.to });
        open = null;
      }
      continue;
    }
    if (token.kind !== "start" && token.kind !== "empty") continue;
    const { tag } = readTag(text, token.from);
    if (!tag) continue;
    const scope = new Map(scopes.at(-1));
    /** @type {Record<string, string>} */
    const values = {};
    for (const a of tag.attributes) {
      const value = decodeValue(text.slice(a.valueFrom, a.valueTo));
      values[a.name] = value;
      if (a.name === "xmlns") scope.set("", value);
      else if (a.name.startsWith("xmlns:")) scope.set(a.name.slice(6), value);
    }
    const prefix = tag.name.includes(":") ? tag.name.slice(0, tag.name.indexOf(":")) : "";
    const isInclude = !open && localOf(tag.name) === "include" && scope.get(prefix) === XINCLUDE;
    if (isInclude) {
      const href = (values.href ?? "").trim();
      const ok = isBareName(href) && !("xpointer" in values) && (values.parse ?? "xml") === "xml";
      if (!ok) refused.push(href);
      if (token.kind === "empty") {
        if (ok) includes.push({ href, from: token.from, to: token.to });
      } else open = { href, from: token.from, depth: scopes.length, ok };
    }
    if (token.kind === "start") scopes.push(scope);
  }
  return { includes, refused, reason: error ? error.reason : "" };
}

/**
 * The local name of the first element of a text, the root of a well-formed
 * document, or "" where the scanner finds none.
 * @param {string} text
 */
export function rootOf(text) {
  const first = scan(text).tokens.find((t) => t.kind === "start" || t.kind === "empty");
  return first ? localOf(first.name) : "";
}

/** The number of line breaks of a text, counted as XML counts lines. @param {string} text */
const breaks = (text) => text.match(/\r\n|\r|\n/g)?.length ?? 0;

/**
 * The end of the prolog of a companion: its XML declaration, comments,
 * processing instructions and document type before the root element, which
 * cannot stand where the include stood. -1 where the scanner finds no root.
 * @param {string} text
 */
function rootStart(text) {
  const root = scan(text).tokens.find((t) => t.kind === "start" || t.kind === "empty");
  return root ? root.from : -1;
}

/**
 * A document with the companions it names in place of their includes, as a
 * validator reads it, and where each line of it comes from: the document
 * ("") or the href of a companion, with the line there. An include whose
 * companion is not given stays as it is.
 * @param {string} text
 * @param {Map<string, string>} companions the text of each companion by its href
 * @returns {{ text: string, origin: (line: number) => { file: string, line: number } }}
 */
export function inPlace(text, companions) {
  const { includes } = includesOf(text);
  /** Where each stretch of the result begins: its first line there and the file and line it comes from. @type {{ at: number, file: string, line: number }[]} */
  const segments = [{ at: 1, file: "", line: 1 }];
  let out = "";
  let last = 0;
  let line = 1;
  const placed = new Set();
  for (const include of includes) {
    const companion = companions.get(include.href);
    // A companion named twice is put in place once; the second include stays and is named (crossFileFindings).
    if (companion === undefined || placed.has(include.href)) continue;
    placed.add(include.href);
    const start = rootStart(companion);
    if (start < 0) continue;
    const before = text.slice(last, include.from);
    out += before;
    line += breaks(before);
    const body = companion.slice(start);
    segments.push({ at: line, file: include.href, line: 1 + breaks(companion.slice(0, start)) });
    out += body;
    line += breaks(body);
    last = include.to;
    segments.push({ at: line, file: "", line: 1 + breaks(text.slice(0, last)) });
  }
  out += text.slice(last);
  return {
    text: out,
    origin(at) {
      let found = segments[0];
      for (const s of segments) if (s.at <= at) found = s;
      return { file: found.file, line: found.line + (at - found.at) };
    },
  };
}

/**
 * A finding about a document with its companions in place, at its line in
 * the document, or with the file and line of the companion it stands in,
 * where no jump into the document leads.
 * @template {{ message: string, line: number }} F
 * @param {F} finding @param {(line: number) => { file: string, line: number }} origin
 * @returns {F}
 */
export function locate(finding, origin) {
  if (!finding.line) return finding;
  const at = origin(finding.line);
  return at.file ? { ...finding, message: t("companions.schemaIn", { name: at.file, line: at.line, message: finding.message }), line: 0 } : { ...finding, line: at.line };
}

/** The identifiers a text declares and its pointers to a bare identifier, each with its line. @param {string} text */
/** The TEI attributes whose `#` values point to an identifier; others, such as a colour in @style, are no pointers. */
export const POINTING = new Set(["ana", "copyOf", "corresp", "end", "facs", "from", "hand", "next", "prev", "ref", "resp", "sameAs", "scribeRef", "source", "spanTo", "start", "synch", "target", "to", "who", "wit"]);

function idsAndPointers(text) {
  /** @type {Set<string>} */
  const ids = new Set();
  /** @type {{ element: string, attribute: string, pointer: string, line: number }[]} */
  const pointers = [];
  let line = 1;
  let counted = 0;
  for (const token of scan(text).tokens) {
    if (token.kind !== "start" && token.kind !== "empty") continue;
    const { tag } = readTag(text, token.from);
    if (!tag) continue;
    for (const a of tag.attributes) {
      if (a.name === "xmlns" || a.name.startsWith("xmlns:")) continue;
      const value = decodeValue(text.slice(a.valueFrom, a.valueTo));
      if (a.name === "xml:id") {
        ids.add(value.trim());
        continue;
      }
      if (!POINTING.has(localOf(a.name)) || !value.includes("#")) continue;
      // Lines end as in inPlace: CRLF, CR or LF.
      for (; counted < a.valueFrom; counted++) {
        const c = text.charCodeAt(counted);
        if (c === 0x0a || (c === 0x0d && text.charCodeAt(counted + 1) !== 0x0a)) line++;
      }
      for (const token of value.split(/\s+/)) if (token.startsWith("#") && token.length > 1) pointers.push({ element: localOf(tag.name), attribute: a.name, pointer: token, line });
    }
  }
  return { ids, pointers };
}

/**
 * What a document and its companions say about each other as files of one
 * document: an include that names the same companion twice, an identifier
 * declared in two files, and a pointer of a companion to an identifier that
 * none of the files declares. Since a save writes the companions before the
 * document, a save that stopped between the files leaves the companions it
 * wrote pointing past a document it did not write, so such a pointer is also
 * what an interrupted save leaves. A pointer the edition places in a
 * document beyond these files is left to the reference check.
 * @param {string} text the document
 * @param {{ name: string, text: string }[]} companions
 * @param {(pointer: string, where: { element: string, attribute: string }) => boolean} [outside]
 * @returns {{ file: string, message: string, keys: string[] }[]} with the keys of js/faults.js
 */
export function crossFileFindings(text, companions, outside = () => false) {
  /** @type {{ file: string, message: string, keys: string[] }[]} */
  const findings = [];
  const seen = new Set();
  for (const { href } of includesOf(text).includes) {
    if (seen.has(href)) findings.push({ file: "", message: t("companions.namedTwice", { name: href }), keys: [faultKey("include")] });
    seen.add(href);
  }
  const files = [{ name: "", text }, ...companions].map((f) => ({ name: f.name, ...idsAndPointers(f.text) }));
  /** @type {Map<string, string[]>} */
  const owners = new Map();
  for (const f of files) for (const id of f.ids) owners.set(id, [...(owners.get(id) ?? []), f.name]);
  for (const [id, names] of owners) {
    // Each file beyond the first is a fault of its own, so one more is new where two were known.
    if (names.length > 1) findings.push({ file: names[1], message: t("companions.idTwice", { id, names: names.map((n) => n || t("companions.theDocument")).join(", ") }), keys: names.slice(1).map(() => faultKey("id", id)) });
  }
  for (const f of files.slice(1)) {
    for (const p of f.pointers) {
      if (owners.has(p.pointer.slice(1)) || outside(p.pointer, { element: p.element, attribute: p.attribute }) === true) continue;
      findings.push({ file: f.name, message: t("companions.pointsNowhere", { name: f.name, line: p.line, attribute: p.attribute, pointer: p.pointer }), keys: [faultKey("companion", p.element, p.attribute, p.pointer)] });
    }
  }
  return findings;
}

/**
 * The file names of the companions of a document saved under a new name:
 * a companion whose name begins with the name of the document before its
 * .xml takes the new name there, as kodex-buch.facs.xml becomes
 * neu.facs.xml beside neu.xml, and any other takes the new name before it.
 * @param {string} from the file name of the document @param {string} to its new file name
 * @param {string[]} names the companions
 * @returns {Map<string, string>} the new name of each companion
 */
export function derivedNames(from, to, names) {
  const stem = (/** @type {string} */ name) => name.replace(/\.xml$/i, "");
  const [old, now] = [stem(from), stem(to)];
  return new Map(names.map((name) => [name, name.startsWith(`${old}.`) || name.startsWith(`${old}-`) || name.startsWith(`${old}_`) ? now + name.slice(old.length) : `${now}.${name}`]));
}

/**
 * The edits that let the includes of a document name the companions by new
 * names, each a change of the value of its href.
 * @param {string} text @param {Map<string, string>} names the new name of each companion
 * @returns {{ from: number, to: number, insert: string }[]}
 */
export function renamedIncludes(text, names) {
  const edits = [];
  for (const { href, from } of includesOf(text).includes) {
    const name = names.get(href);
    if (name === undefined) continue;
    const { change } = attributeChange(text, from, "href", (quote) => escapeAttribute(name, quote));
    if (change) edits.push(change);
  }
  return edits;
}
