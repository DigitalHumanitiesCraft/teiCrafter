import { getXmlId, isTeiElement, parseDocument, walk } from "./tei-document.js";
import { projectMemberPath } from "./project-path.js";
import { requireId, xmlAttr } from "./xml-records.js";

const links = new Set(["ref", "target", "corresp", "facs", "from", "to", "wit", "sameAs", "copyOf", "resp", "ana"]);

/** Inspect simple TEI pointers only between known output members. Never open a URI. */
export function projectReferenceIssue(documents) {
  if (documents.length < 2) return null;
  const members = new Map(documents.map((entry) => [entry.name, entry]));
  const targets = new Map();
  for (const { name, raw } of documents) {
    if (!raw.includes("#") && !raw.includes("&")) continue;
    walk(parseDocument(raw).root, (node) => {
      if (node.type !== "element") return;
      if (xmlAttr(node, "base")) return false;
      if (!isTeiElement(node)) return;
      for (const attr of node.attrs) {
        if (attr.namespaceURI != null || !links.has(attr.localName)) continue;
        for (const token of attr.value.split(/\s+/)) {
          const hash = token.indexOf("#");
          if (hash < 1) continue;
          const file = projectMemberPath(name, token.slice(0, hash));
          if (file === name || !members.has(file)) continue;
          let id;
          try {
            id = decodeURIComponent(token.slice(hash + 1));
            if (requireId(id) !== id) continue;
          } catch { continue; }
          if (!targets.has(file)) targets.set(file, new Map());
          const ids = targets.get(file);
          if (!ids.has(id)) ids.set(id, { source: name, count: 0 });
        }
      }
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
