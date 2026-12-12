import { getXmlId, isTeiElement, parseDocument, walk } from "./tei-document.js";
import { projectMemberPath } from "./project-path.js";
import { idIndex, requireId, xmlAttr } from "./xml-records.js";

const links = new Set(["ref", "target", "corresp", "facs", "from", "to", "wit", "sameAs", "copyOf", "resp", "ana"]);

function visitPointers(doc, visit) {
  walk(doc.root, (node) => {
    if (node.type !== "element") return;
    if (xmlAttr(node, "base")) return false;
    if (!isTeiElement(node)) return;
    for (const attr of node.attrs) {
      if (attr.namespaceURI != null || !links.has(attr.localName) || !attr.value.includes("#")) continue;
      for (const token of attr.value.split(/\s+/)) {
        const hash = token.indexOf("#");
        if (hash < 0) continue;
        let id;
        try {
          id = decodeURIComponent(token.slice(hash + 1));
          if (requireId(id) !== id) continue;
        } catch { continue; }
        visit(token.slice(0, hash), id, attr.localName);
      }
    }
  });
}

export function localReferenceIssue(doc) {
  if (!doc.raw.includes("#") && !doc.raw.includes("&")) return null;
  let ids;
  let issue = null;
  visitPointers(doc, (path, id, attribute) => {
    if (path || issue) return;
    ids ??= idIndex(doc);
    if (!ids.get(id)) issue = { attribute, id, reason: ids.has(id) ? "ambiguous" : "missing" };
  });
  return issue;
}

/** Inspect simple TEI pointers only between known output members. Never open a URI. */
export function projectReferenceIssue(documents) {
  if (documents.length < 2) return null;
  const members = new Map(documents.map((entry) => [entry.name, entry]));
  const targets = new Map();
  for (const { name, raw } of documents) {
    if (!raw.includes("#") && !raw.includes("&")) continue;
    visitPointers(parseDocument(raw), (path, id) => {
      if (!path) return;
      const file = projectMemberPath(name, path);
      if (file === name || !members.has(file)) return;
      if (!targets.has(file)) targets.set(file, new Map());
      const ids = targets.get(file);
      if (!ids.has(id)) ids.set(id, { source: name, count: 0 });
    });
  }
  // Retain requested IDs, not the parsed trees of a large edition.
  for (const [file, ids] of targets) {
    walk(parseDocument(members.get(file).raw).root, (node) => {
      if (node.type !== "element") return;
      const target = ids.get(getXmlId(node));
      if (target) target.count++;
    });
    for (const [id, { source, count }] of ids) {
      if (count !== 1) return { source, file, id, count };
    }
  }
  return null;
}
