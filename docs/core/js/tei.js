// Generic TEI reading: well-formedness, header facts and page breaks. Nothing
// here knows about a particular edition; its specifics live in the edition.

import { xml } from "../vendor/codemirror/codemirror.js";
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

/**
 * Page index (0-based) of a caret offset in the raw source: the number of
 * <pb> tags before it, minus one. Works on text, so it also follows the caret
 * while the document is temporarily not well-formed.
 * @param {string} text
 * @param {number} offset
 */
export function pageAtOffset(text, offset) {
  const matches = text.slice(0, offset).match(/<pb[\s/>]/g);
  return Math.max(0, (matches?.length ?? 0) - 1);
}

const referenceParser = xml().language.parser;
const XML_WS = /[\t\n\r ]+/;
const XML_ENTITIES = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' };

function attributeValue(value) {
  return value.slice(1, -1).replace(/&(amp|apos|gt|lt|quot|#x[\da-fA-F]+|#\d+);/g, (match, name) => {
    if (name[0] !== "#") return XML_ENTITIES[name];
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/**
 * Local TEI pointers with positions from the vendored XML parser.
 * The caller first checks well-formedness. Responsibility and page changes
 * use local targets. Other facsimile URIs and authority references are not dereferenced.
 * @param {string} text
 * @returns {{ key: string, message: string, line: number, column: number, severity: "error" | "warning" }[]}
 */
export function referenceProblems(text) {
  if (!/\b(?:facs|resp|ref)\s*=/.test(text)) return [];
  const contexts = [];
  const ids = new Map();
  const pointers = [];
  referenceParser.parse(text).iterate({
    enter(node) {
      if (node.name !== "Element") return;
      const parent = contexts.at(-1);
      const tag = node.node.firstChild;
      const nameNode = tag?.getChild("TagName");
      const name = nameNode ? text.slice(nameNode.from, nameNode.to) : "";
      const attrs = new Map();
      for (const attr of tag?.getChildren("Attribute") ?? []) {
        const attribute = attr.getChild("AttributeName");
        const value = attr.getChild("AttributeValue");
        if (!attribute || !value) continue;
        attrs.set(text.slice(attribute.from, attribute.to), {
          value: attributeValue(text.slice(value.from, value.to)), offset: attribute.from,
        });
      }
      let namespaces = parent?.namespaces ?? new Map();
      for (const [key, { value }] of attrs) {
        if (key !== "xmlns" && !key.startsWith("xmlns:")) continue;
        if (namespaces === parent?.namespaces) namespaces = new Map(namespaces);
        namespaces.set(key === "xmlns" ? "" : key.slice(6), value);
      }
      const colon = name.indexOf(":");
      const prefix = colon < 0 ? "" : name.slice(0, colon);
      const local = namespaces.get(prefix) === TEI_NS ? name.slice(colon + 1) : "";
      const header = local === "teiHeader" || !!parent?.header;
      const facsimile = local === "facsimile" || !!parent?.facsimile;
      contexts.push({ namespaces, local, header, facsimile });
      const id = attrs.get("xml:id")?.value;
      if (id) {
        const kind = facsimile && (local === "surface" || local === "zone") ? local
          : header && local === "respStmt" && parent?.local === "titleStmt" ? "resp" : "";
        ids.set(id, ids.has(id) ? "" : kind);
      }
      if (!local) return;
      for (const attr of ["facs", "resp", "ref"]) {
        const entry = attrs.get(attr);
        if (entry) pointers.push({ local, attr, ...entry });
      }
    },
    leave(node) {
      if (node.name === "Element") contexts.pop();
    },
  });

  const problems = [];
  let line = 1;
  let lineStart = 0;
  const breaks = /\r\n|\r|\n/g;
  let next = breaks.exec(text);
  function add(local, attr, token, offset, message, severity) {
    while (next && next.index < offset) {
      line++;
      lineStart = next.index + next[0].length;
      next = breaks.exec(text);
    }
    problems.push({ key: JSON.stringify([local, attr, token]), message, severity, line, column: offset - lineStart + 1 });
  }
  for (const { local, attr, value, offset } of pointers.sort((a, b) => a.offset - b.offset)) {
    const tokens = value.split(XML_WS).filter(Boolean);
    if (attr === "ref") {
      if (!tokens.length) add(local, attr, "", offset, t("references.emptyRef"), "warning");
      continue;
    }
    if (attr === "facs" && local === "pb" && (tokens.length !== 1 || !tokens[0].startsWith("#"))) {
      add(local, attr, value, offset, t("references.pbFacs"), "error");
      continue;
    }
    const allowed = attr === "resp" ? ["resp"] : local === "pb" ? ["surface"] : ["surface", "zone"];
    const invalid = [...new Set(tokens)].filter((token) => {
      if (!token.startsWith("#")) return attr === "resp";
      return !allowed.includes(ids.get(token.slice(1)));
    });
    if (invalid.length) {
      const names = invalid.join(", ");
      const target = attr === "resp" ? "references.noRole" : local === "pb" ? "references.noSurface" : "references.noZone";
      add(local, attr, names, offset, t(target, { attribute: attr, names }), "error");
    }
  }
  return problems;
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
