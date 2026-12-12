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

function destination(name, path) {
  return path ? projectMemberPath(name, path) : name;
}

export function projectReferencesId(doc, name, documents, id) {
  function pointsHere(source, parsed) {
    let found = false;
    visitPointers(parsed, (path, target) => {
      if (target === id && destination(source, path) === name) found = true;
    });
    return found;
  }
  return pointsHere(name, doc) || documents.some(entry =>
    entry.name !== name && pointsHere(entry.name, parseDocument(entry.raw)));
}

export function localReferenceIssue(doc, name = "") {
  if (!doc.raw.includes("#") && !doc.raw.includes("&")) return null;
  let ids;
  let issue = null;
  visitPointers(doc, (path, id, attribute) => {
    if (issue || destination(name, path) !== name) return;
    ids ??= idIndex(doc);
    if (!ids.get(id)) issue = { attribute, id, reason: ids.has(id) ? "ambiguous" : "missing" };
  });
  return issue;
}

/** Never dereference a URI outside the captured output. */
export function projectReferenceIssue(documents, { includeFragments = true } = {}) {
  const members = new Map(documents.map((entry) => [entry.name, entry]));
  const targets = new Map();
  for (const { name, raw } of documents) {
    if (!raw.includes("#") && !raw.includes("&")) continue;
    visitPointers(parseDocument(raw), (path, id) => {
      if (!path && !includeFragments) return;
      const file = destination(name, path);
      if (!members.has(file)) return;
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

export function requireReferences(documents, inspect = projectReferenceIssue) {
  const issue = inspect(documents);
  if (issue) throw new Error(`Check ${issue.source}: the target ${issue.file}#${issue.id} is ${issue.count ? "ambiguous" : "missing"}.`);
}
