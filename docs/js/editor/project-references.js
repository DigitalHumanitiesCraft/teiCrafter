import { getAttrObjInNamespace, getXmlId, isTeiElement, parseDocument, walk, XML_NAMESPACE } from "./tei-document.js";
import { portablePathKey, projectMemberPath } from "./project-path.js";
import { hasReferenceTo, idIndex, referenceTokens, requireId } from "./xml-records.js";

const links = new Set(["ref", "target", "corresp", "facs", "from", "to", "wit", "resp", "ana",
  "synch", "sameAs", "copyOf", "next", "prev", "exclude", "select"]);
const covered = (node, attr) => isTeiElement(node) && attr.namespaceURI == null && links.has(attr.localName);
// Scan lexical XML: an escaped ampersand can precede literal entity-like text.
const entity = /&(?!(?:amp|lt|gt|apos|quot);)[\p{L}_:][^\s;&]*;/u;
const absolute = /^(?:\/|[a-z][a-z0-9+.-]*:)/i;

// Keep a directory base distinct from a document base, including nested xml:base.
// null means external, undefined means an unsafe or unresolved base.
function pointerFile(name, node, path) {
  if (absolute.test(path)) return null;
  const bases = [];
  for (let el = node; el?.type === "element"; el = el.parent) {
    const base = getAttrObjInNamespace(el, XML_NAMESPACE, "base");
    if (!base?.value) continue;
    if (entity.test(base.rawValue)) return undefined;
    if (absolute.test(base.value)) return null;
    bases.push(base.value);
  }
  let file = name;
  for (const base of bases.reverse()) {
    if (base.includes("//") || base.includes("\\")) return undefined;
    const directory = /(?:^|\/)\.{0,2}$/.test(base);
    const resolved = projectMemberPath(file, directory ? base + "/_" : base);
    if (!resolved) return undefined;
    file = directory ? resolved.slice(0, -1) : resolved;
  }
  if (!path) return bases.length && (!file || file.endsWith("/")) ? undefined : { file, qualified: !!bases.length };
  const target = projectMemberPath(file, path);
  if (target === null && !bases.length) return null;
  if (!target) return undefined;
  return { file: target, qualified: true };
}

function fragmentIds(value) {
  try {
    const fragment = decodeURIComponent(value);
    const pointer = /^xpointer\(id\((['"])([^'"]+)\1\)\)$/.exec(fragment);
    const element = /^element\(([^()/\s]+)\)$/.exec(fragment);
    const range = /^range\(([^,()]+),\s*([^,()]+)\)$/.exec(fragment);
    const ids = range ? range.slice(1).map(id => id.trim()) : [pointer?.[2] ?? element?.[1] ?? fragment];
    if (ids.every(id => requireId(id) === id)) return ids;
  } catch { /* Invalid percent encoding or XML ID. */ }
  return null;
}

function visitPointers(doc, name, visit, includeFiles = false) {
  walk(doc.root, node => {
    if (node.type !== "element") return;
    for (const attr of node.attrs) {
      if (!covered(node, attr)) continue;
      const attribute = attr.localName;
      if (entity.test(attr.rawValue)) {
        visit({ problem: `Cannot resolve an entity in @${attribute} in ${name || "this document"}.` });
        continue;
      }
      if (!includeFiles && !attr.value.includes("#")) continue;
      for (const [token] of attr.value.matchAll(referenceTokens)) {
        const hash = token.indexOf("#");
        if (hash < 0 && !includeFiles) continue;
        const path = hash < 0 ? token : token.slice(0, hash);
        const location = pointerFile(name, node, path);
        if (location === null) continue;
        const file = location?.file;
        // The folder resolver collapses separators that URI paths retain.
        // Keep the candidate name only to distinguish members from unrelated files.
        if (location && (path.includes("//") || path.includes("\\") || path.endsWith("/"))) {
          visit({ file, attribute, problem: `Cannot resolve @${attribute} in ${name}: check path separators in ${path}.` });
          continue;
        }
        if (hash < 0 && location) { visit(location); continue; }
        const ids = fragmentIds(token.slice(hash + 1));
        if (file === undefined || !ids) {
          const reason = file === undefined ? "the referenced path or xml:base" : "the referenced expression";
          visit({ file, qualified: location?.qualified, attribute, problem: `Cannot resolve @${attribute} in ${name || "this document"}: check ${reason} (${token}).` });
        } else {
          for (const id of ids) visit({ ...location, id, attribute });
        }
      }
    }
  });
}

// A numbered first-save name must not turn a self-link into a link to the
// occupied file, or make an unrelated path refer to the newly created file.
export function canRenameOutput(raw, name, candidate) {
  const names = new Set([portablePathKey(name), portablePathKey(candidate)]);
  let safe = true;
  visitPointers(parseDocument(raw), name, ({ file, qualified, problem }) => {
    if (problem || (qualified && names.has(portablePathKey(file)))) safe = false;
  }, true);
  return safe;
}

function filenameMismatch(source, file, expected) {
  return `Filename mismatch in ${source}: ${file} differs from ${expected}. Check the exact path before continuing.`;
}

function memberIndex(documents) {
  const members = new Map();
  for (const entry of documents) {
    const key = portablePathKey(entry.name);
    if (members.has(key)) throw new Error(`Ambiguous project filenames: ${members.get(key).name} and ${entry.name}.`);
    members.set(key, entry);
  }
  return members;
}

export function projectReferencesId(doc, name, documents, id) {
  const key = portablePathKey(name);
  const active = memberIndex(documents).get(key);
  if (active && active.name !== name) throw new Error(`Ambiguous project filenames: ${name} and ${active.name}.`);
  // Keep the conservative local guard for attributes outside the TEI reader.
  if (id && hasReferenceTo(doc, id, covered)) return true;
  function pointsHere(source, parsed) {
    let found = false;
    visitPointers(parsed, source, pointer => {
      if (pointer.file !== undefined && portablePathKey(pointer.file) !== key) return;
      if (pointer.problem) throw new Error(pointer.problem);
      if (pointer.id === id && pointer.file !== name) throw new Error(filenameMismatch(source, pointer.file, name));
      if (pointer.id === id) found = true;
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
  visitPointers(doc, name, ({ file, id, attribute, problem }) => {
    if (issue || (file !== undefined && portablePathKey(file) !== portablePathKey(name))) return;
    if (problem) { issue = { problem }; return; }
    if (file !== name) { issue = { problem: filenameMismatch(name, file, name), id, attribute }; return; }
    ids ??= idIndex(doc);
    if (!ids.get(id)) issue = { attribute, id, reason: ids.has(id) ? "ambiguous" : "missing" };
  });
  return issue;
}

/** Never dereference a URI outside the captured output. */
export function projectReferenceIssue(documents, { includeFragments = true } = {}) {
  const members = memberIndex(documents);
  const targets = new Map();
  for (const { name, raw } of documents) {
    if (!raw.includes("#") && !raw.includes("&")) continue;
    visitPointers(parseDocument(raw), name, ({ file, id, qualified, problem }) => {
      const member = file === undefined ? null : members.get(portablePathKey(file));
      if (file !== undefined && !member) return;
      // A bare fragment is advisory in standalone output, also when its expression is unreadable.
      if (qualified === false && !includeFragments) return;
      if (problem) throw new Error(problem);
      if (!qualified && !includeFragments) return;
      if (member.name !== file) throw new Error(filenameMismatch(name, file, member.name));
      if (!targets.has(member)) targets.set(member, new Map());
      const ids = targets.get(member);
      if (!ids.has(id)) ids.set(id, { source: name, count: 0 });
    });
  }
  // Retain requested IDs, not the parsed trees of a large edition.
  for (const [{ name: file, raw }, ids] of targets) {
    walk(parseDocument(raw).root, (node) => {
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
