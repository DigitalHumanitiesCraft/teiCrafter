/**
 * teiCrafter Editor -- StandOff / entity index model (DOM-free, lossless).
 *
 * A schema-light layer over the generic core: it reads and edits TEI standOff
 * entities (person, place, org, event, work) and the in-text mentions that link to
 * them. It uses only DOM-free modules so it runs in
 * the browser (editor-app.js) and in Node (headless proofs) with identical logic.
 *
 * The raw string stays canonical. Every mutation is an offset splice via
 * spliceDocument, which returns a NEW re-parsed doc; a no-op returns the SAME doc,
 * so a load -> serialize round-trip is byte-identical by construction.
 *
 * Shared entity shape (the seeded example and this module agree on it exactly):
 *   <standOff>
 *     <listPerson><person xml:id="..."><persName>Name</persName></person></listPerson>
 *     <listPlace><place xml:id="..."><placeName>Name</placeName></place></listPlace>
 *     <listOrg><org xml:id="..."><orgName>Name</orgName></org></listOrg>
 *     <listEvent><event xml:id="..."><label>Label</label></event></listEvent>
 *     <listBibl><bibl xml:id="..."><title>Title</title></bibl></listBibl>
 *   </standOff>
 * Authority identifiers (GND / GeoNames / Wikidata) attach to any entity as
 * <idno type="GND">value</idno> children; @ref stays reserved for the mention
 * pointer. An in-text mention links by wrapping it in <name ref="#id">...</name>.
 */

import {
  walk,
  getUnqualifiedAttr as getAttr,
  getAttrObjInNamespace,
  getXmlId,
  teiElementsByLocal as elementsByLocal,
  firstTeiByLocal as firstByLocal,
  isTeiElement,
  isReadingContext,
  textNodes,
  textOf,
  spliceDocument,
  editAttrValue,
  escapeText,
  escapeAttr,
  ancestorWithXmlId,
  qualifyTeiMarkup,
} from "./tei-document.js";
import { parseEdition } from "./edition.js";
import { appendChild, applyEdits, assertUnreferenced, idIndex, patchText } from "./xml-records.js";
import { resolvedSpanGroups, spanEntityId } from "./span-projection.js";

// Responsibility pointer marking AI-proposed content. The editor renders it violet
// (per design.md). Confirmation keeps the pointer, records acceptance in @ana and
// adds the confirming person to @resp; rejection deletes the proposal. It is a TEI
// @resp value, so it stays schema-valid and round-trips losslessly.
export const AI_RESP = "#ai";
import { acceptProposal, hasResponsibility, isPendingProposal } from "./proposal-provenance.js";

// Map an entity type to its list element, entity element, and name element.
const TYPE_MAP = Object.freeze({
  person: { list: "listPerson", entity: "person", name: "persName" },
  place: { list: "listPlace", entity: "place", name: "placeName" },
  org: { list: "listOrg", entity: "org", name: "orgName" },
  event: { list: "listEvent", entity: "event", name: "label" },
  work: { list: "listBibl", entity: "bibl", name: "title" },
});

// Reverse lookup: entity local-name -> type key.
const ENTITY_TO_TYPE = Object.freeze({
  person: "person",
  place: "place",
  org: "org",
  event: "event",
  bibl: "work",
});

const ID_PREFIX = Object.freeze({ person: "pers", place: "plc", org: "org", event: "evt", work: "wrk" });

// The authority registers an entity's <idno type="..."> may name, in UI order.
export const AUTHORITIES = Object.freeze(["GND", "GeoNames", "Wikidata"]);

// ---- id helpers ------------------------------------------------------------

/**
 * Turn an arbitrary string into an NCName-safe id fragment.
 * NCName: starts with a letter or underscore, then letters, digits, '-', '_', '.'.
 * Returns a lowercased ASCII slug; empty input yields "".
 */
export function slugify(s) {
  let out = String(s == null ? "" : s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip combining marks
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_") // collapse non-NCName runs to underscore
    .replace(/[._-]{2,}/g, "_") // collapse mixed/repeated separator runs (e.g. "victorg._5") to one underscore
    .replace(/^[._-]+/, "") // a leading '.', '-' is not a valid NCName start
    .replace(/[._-]+$/, "");
  // An NCName may not start with a digit; prefix an underscore if it would.
  if (out && /^[0-9]/.test(out)) out = "_" + out;
  return out;
}

/** Collect every xml:id present in the document. */
export function collectIds(doc) {
  const ids = new Set();
  walk(doc.root, (n) => {
    if (n.type === "element") {
      const id = getXmlId(n);
      if (id) ids.add(id);
    }
  });
  return ids;
}

/** Make an id unique against an existing set by appending _2, _3, ... if needed. */
export function uniquify(base, taken) {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(base + "_" + i)) i++;
  return base + "_" + i;
}

// ---- read ------------------------------------------------------------------

/** Decoded text of the first descendant element with the given local-name. */
function firstChildText(doc, el, localName) {
  const hit = firstByLocal(el, localName);
  if (!hit) return null;
  return textNodes(hit).map((t) => textOf(doc, t)).join("").trim() || null;
}

/** All decoded text directly inside an element (descendant text nodes joined). */
function allText(doc, el) {
  return textNodes(el).map((t) => textOf(doc, t)).join("").trim();
}

/** The document element, preferring TEI when a lenient parse exposes others. */
function documentElement(doc) {
  const elements = (doc.root.children || []).filter((child) => child.type === "element");
  return elements.find((child) => isTeiElement(child, "TEI")) || null;
}

/** Direct element children matching a local name. */
function directChildren(el, localName) {
  if (!el) return [];
  return (el.children || []).filter(
    (child) => isTeiElement(child, localName),
  );
}

/** The TEI-level standOff governed by this module, excluding nested/header data. */
export function topLevelStandOff(doc) {
  return directChildren(documentElement(doc), "standOff")[0] || null;
}

/** A TEI qualified name using the namespace prefix of its insertion context. */
function teiQName(doc, localName, context = null) {
  let source = context;
  while (source?.type === "element" && !isTeiElement(source)) source = source.parent;
  source = (isTeiElement(source) ? source : null) || topLevelStandOff(doc) || documentElement(doc);
  return source?.prefix ? `${source.prefix}:${localName}` : localName;
}

/**
 * The authority identifiers carried by an entity as <idno type="...">value</idno>
 * children. Returns [{ type, value }] in document order; an absent type is "".
 */
function readAuthorities(doc, el) {
  return elementsByLocal(el, "idno").map((idno) => ({
    type: getAttr(idno, "type") || "",
    value: allText(doc, idno),
  }));
}

function readOne(doc, el, type, responsibility) {
  const desc = TYPE_MAP[type];
  const id = getXmlId(el);
  const name = firstChildText(doc, el, desc.name) || allText(doc, el) || "";
  const ai = isPendingProposal(el, responsibility);
  const aiOrigin = hasResponsibility(el, responsibility);
  return { id, type, name, node: el, ai, aiOrigin, authorities: readAuthorities(doc, el) };
}

/**
 * Works live as <bibl> inside <listBibl> inside <standOff>. <bibl> is also a common
 * bibliographic element in the teiHeader (sourceDesc), so works are read scoped to
 * standOff/listBibl rather than document-wide, to avoid pulling in header citations.
 */
function readType(doc, type, responsibility) {
  const standOff = topLevelStandOff(doc);
  if (!standOff) return [];
  const desc = TYPE_MAP[type];
  const out = [];
  for (const list of directChildren(standOff, desc.list)) {
    for (const el of directChildren(list, desc.entity)) out.push(readOne(doc, el, type, responsibility));
  }
  return out;
}

/**
 * Read every entity in the document's TEI-level <standOff>. Header and reading-text
 * elements with the same local names are editorial source data and stay outside the
 * mutable register. Each entity is
 * E = { id, type, name, node, authorities }; name from persName/placeName/orgName/
 * label/title else first text; authorities from <idno type="..."> children.
 */
export function readEntities(doc, responsibility = AI_RESP) {
  const persons = readType(doc, "person", responsibility);
  const places = readType(doc, "place", responsibility);
  const orgs = readType(doc, "org", responsibility);
  const events = readType(doc, "event", responsibility);
  const works = readType(doc, "work", responsibility);
  return { persons, places, orgs, events, works };
}

// ---- standOff scaffolding --------------------------------------------------

/**
 * The document's dominant newline, so scaffolding we insert matches the file's
 * line endings instead of forcing LF into an otherwise CRLF document.
 */
function docNewline(doc) {
  return doc && doc.raw && doc.raw.indexOf("\r\n") !== -1 ? "\r\n" : "\n";
}

/**
 * Ensure a <standOff> exists. If absent, insert "<standOff>\n  </standOff>" at the
 * best available anchor, in order of preference: after the teiHeader end tag, else
 * just before <text> (standOff precedes the body, as TEI expects), else as the
 * first child of the document element. Only if the input has no element at all do
 * we leave it untouched. Returns { doc, created }: a NEW doc when inserted, the
 * SAME doc when already present (or unanchorable).
 */
export function ensureStandOff(doc) {
  const existing = topLevelStandOff(doc);
  if (existing) {
    if (!existing.selfClosing) return { doc, created: false };
    const fragment = doc.raw.slice(existing.outerStart, existing.outerEnd);
    const closeAt = fragment.lastIndexOf("/>");
    if (closeAt < 0) return { doc, created: false };
    const replacement = fragment.slice(0, closeAt) + ">" + `</${existing.qname}>`;
    return {
      doc: spliceDocument(doc, existing.outerStart, existing.outerEnd, replacement),
      created: false,
    };
  }
  const nl = docNewline(doc);
  const standOffName = teiQName(doc, "standOff", documentElement(doc));
  const block = nl + "  <" + standOffName + ">" + nl + "  </" + standOffName + ">";

  const docEl = documentElement(doc);

  // Preferred anchor: right after the teiHeader end tag.
  const header = directChildren(docEl, "teiHeader")[0] || null;
  if (header && header.etagEnd != null) {
    return { doc: spliceDocument(doc, header.etagEnd, header.etagEnd, block), created: true };
  }
  // Fallback 1: immediately before <text>, so standOff precedes the body.
  const text = directChildren(docEl, "text")[0] || null;
  if (text && text.outerStart != null) {
    return { doc: spliceDocument(doc, text.outerStart, text.outerStart, block + nl), created: true };
  }
  // Fallback 2: as the first child of the document element (e.g. <TEI>).
  if (docEl && docEl.contentStart != null) {
    return { doc: spliceDocument(doc, docEl.contentStart, docEl.contentStart, block), created: true };
  }
  // No element to anchor to (empty or element-free input): cannot scaffold.
  return { doc, created: false };
}

/**
 * Ensure a <respStmt> declaring the responsibility that @resp points to exists, so
 * a resp="#ai" marker on model output is a real, non-dangling pointer rather than a
 * bare flag. respId is the @resp value (e.g. "#ai"); the id without the hash becomes
 * the respStmt's xml:id. No-op (SAME doc) when an element already carries that
 * xml:id, or when there is no <titleStmt> to anchor to (degrade, do not scaffold a
 * whole header). One offset splice, so the round-trip stays byte-faithful.
 */
export function ensureRespStmt(doc, respId = AI_RESP) {
  const id = String(respId == null ? "" : respId).replace(/^#/, "").trim();
  if (!id) return doc;
  let found = false;
  walk(doc.root, (n) => { if (!found && n.type === "element" && getXmlId(n) === id) found = true; });
  if (found) return doc;
  const titleStmt = firstByLocal(doc.root, "titleStmt");
  if (!titleStmt || titleStmt.contentEnd == null) return doc;
  const nl = docNewline(doc);
  const respStmtName = teiQName(doc, "respStmt", titleStmt);
  const respName = teiQName(doc, "resp", titleStmt);
  const nameName = teiQName(doc, "name", titleStmt);
  const snippet = nl + "        <" + respStmtName + ' xml:id="' + escapeAttr(id) + '">'
    + nl + "          <" + respName + ">Machine-generated draft, unreviewed (teiCrafter LLM on-ramp)</" + respName + ">"
    + nl + "          <" + nameName + ">AI</" + nameName + ">"
    + nl + "        </" + respStmtName + ">";
  return spliceDocument(doc, titleStmt.contentEnd, titleStmt.contentEnd, snippet);
}

/** True when any element carries respId as one token in its @resp value. */
export function hasRespReference(doc, respId = AI_RESP) {
  const rawResp = String(respId == null ? "" : respId).trim();
  const id = rawResp.replace(/^#/, "");
  if (!id) return false;
  const pointer = rawResp.startsWith("#") ? rawResp : `#${id}`;
  let referenced = false;
  walk(doc.root, (n) => {
    if (referenced || !isTeiElement(n)) return;
    const value = getAttr(n, "resp");
    if (value && value.split(/\s+/).includes(pointer)) referenced = true;
  });
  return referenced;
}

/**
 * Remove the declaration for respId once no @resp token points to it. Callers
 * must only use this for a respStmt they created in the current editing session;
 * an unrelated declaration in the loaded source remains editorial data. The
 * preceding indentation line inserted by ensureRespStmt is removed as well, so
 * ensure followed by final proposal resolution restores the original bytes.
 */
export function removeRespStmtIfUnused(doc, respId = AI_RESP) {
  const rawResp = String(respId == null ? "" : respId).trim();
  const id = rawResp.replace(/^#/, "");
  if (!id) return doc;
  if (hasRespReference(doc, rawResp)) return doc;

  const stmt = elementsByLocal(doc.root, "respStmt")
    .find((n) => getXmlId(n) === id);
  if (!stmt || stmt.outerStart == null || stmt.outerEnd == null) return doc;
  let start = stmt.outerStart;
  while (start > 0 && (doc.raw[start - 1] === " " || doc.raw[start - 1] === "\t")) start--;
  if (start > 0 && doc.raw[start - 1] === "\n") {
    start--;
    if (start > 0 && doc.raw[start - 1] === "\r") start--;
  }
  return spliceDocument(doc, start, stmt.outerEnd, "");
}

/**
 * Ensure the list element for a type exists just inside <standOff>.
 * Returns { doc, list } where list is the (re-parsed) list element.
 * Always returns a list element; inserts one if missing.
 */
function ensureList(doc, type) {
  const desc = TYPE_MAP[type];
  // Make sure standOff is present first.
  const ensured = ensureStandOff(doc);
  doc = ensured.doc;
  const standOff = topLevelStandOff(doc);
  // No anchor was available (element-free input): signal "no list" to the caller.
  if (!standOff) return { doc, list: null };

  // Look for an existing list of this kind inside the standOff.
  let list = directChildren(standOff, desc.list)[0] || null;
  if (list) return { doc, list };

  // Insert an empty list just inside <standOff>, after its start tag.
  const at = standOff.contentStart != null ? standOff.contentStart : standOff.stagEnd;
  const nl = docNewline(doc);
  const listName = teiQName(doc, desc.list, standOff);
  const snippet = nl + "    <" + listName + ">" + nl + "    </" + listName + ">";
  doc = spliceDocument(doc, at, at, snippet);
  list = directChildren(topLevelStandOff(doc), desc.list)[0] || null;
  return { doc, list };
}

// ---- mutate entities -------------------------------------------------------

/**
 * Add an entity of the given type using the shared shape. The id is slugified and
 * uniquified (NCName-safe); the name is escaped. When ai is true the entity is
 * marked resp="#ai" (AI-proposed, unverified). Returns a NEW doc.
 * @param {{id?: string, name?: string, ai?: boolean}} [options]
 */
export function addEntity(doc, type, options = {}) {
  const { id, name, ai = false } = options;
  const desc = TYPE_MAP[type];
  if (!desc) throw new Error("Unknown entity type: " + type);

  const ensured = ensureList(doc, type);
  doc = ensured.doc;
  const list = ensured.list;
  // The input had no element to anchor a standOff to; return it unchanged rather
  // than throwing, so a caller wired to a UI button degrades gracefully.
  if (!list) return doc;

  // Build an NCName-safe, unique id.
  const taken = collectIds(doc);
  let base = slugify(id);
  if (!base) base = slugify(name);
  if (!base) base = ID_PREFIX[type];
  // Ensure it starts with the type prefix when no explicit id was supplied,
  // so generated ids read like pers_/org_/evt_ as in the shared shape.
  if (!id && !base.startsWith(ID_PREFIX[type])) base = ID_PREFIX[type] + "_" + base;
  // A bare prefix with nothing else still needs a discriminator.
  if (base === ID_PREFIX[type]) base = ID_PREFIX[type] + "_1";
  const finalId = uniquify(base, taken);

  const safeName = escapeText(name == null ? "" : name);
  const nl = docNewline(doc);
  const respAttr = ai ? ' resp="' + AI_RESP + '"' : "";
  const entityName = teiQName(doc, desc.entity, list);
  const nameName = teiQName(doc, desc.name, list);
  const el =
    nl + "      <" + entityName + ' xml:id="' + escapeAttr(finalId) + '"' + respAttr + ">" +
    "<" + nameName + ">" + safeName + "</" + nameName + ">" +
    "</" + entityName + ">";

  // Append just before the list's end tag (after the last child / content).
  const at = list.contentEnd != null ? list.contentEnd : list.stagEnd;
  return spliceDocument(doc, at, at, el);
}

/** Find the entity element (person/org/event) carrying xml:id === id, or null. */
function findEntityElement(doc, id) {
  const standOff = topLevelStandOff(doc);
  if (!standOff) return null;
  if (!id) throw new Error("This entry needs a unique xml:id. Edit its XML first.");
  for (const desc of Object.values(TYPE_MAP)) {
    for (const list of directChildren(standOff, desc.list)) {
      const found = directChildren(list, desc.entity).find((el) => getXmlId(el) === id);
      if (found) {
        if (idIndex(doc).get(id) !== found) throw new Error("This entry needs a unique xml:id. Edit its XML first.");
        return found;
      }
    }
  }
  return null;
}

/**
 * Replace the persName/orgName/label text of the entity with xml:id === id.
 * If the name element exists, splice its content; otherwise insert one just inside
 * the entity. Returns a NEW doc (or the SAME doc if nothing matches or no change).
 * @param {{name?: string}} [options]
 */
export function updateEntity(doc, id, options = {}) {
  const { name } = options;
  const el = findEntityElement(doc, id);
  if (!el) return doc;
  const type = ENTITY_TO_TYPE[el.localName];
  const desc = TYPE_MAP[type];
  const nameEl = firstByLocal(el, desc.name);
  if (nameEl) {
    const edits = [];
    patchText(doc, nameEl, name ?? "", edits);
    return applyEdits(doc, edits);
  }
  // No name element yet: insert one just inside the entity.
  const safeName = escapeText(name ?? "");
  if (el.selfClosing) {
    const edits = [];
    appendChild(doc, el, `<${desc.name}>${safeName}</${desc.name}>`, edits);
    return applyEdits(doc, edits);
  }
  const at = el.contentStart != null ? el.contentStart : el.stagEnd;
  const nameName = teiQName(doc, desc.name, el);
  const snippet = "<" + nameName + ">" + safeName + "</" + nameName + ">";
  return spliceDocument(doc, at, at, snippet);
}

/**
 * Remove the whole entity element (person/org/event) with xml:id === id.
 * Returns a NEW doc, or the SAME doc if no such entity exists.
 */
export function deleteEntity(doc, id) {
  const el = findEntityElement(doc, id);
  if (!el || el.outerEnd == null) return doc;
  assertUnreferenced(doc, el, { localOnly: true });
  return spliceDocument(doc, el.outerStart, el.outerEnd, "");
}

/**
 * Change an entity's type (person <-> place <-> org <-> event <-> work), keeping
 * its xml:id, authority idno children, AI marker and any other content, and
 * moving it into the target list (created if absent). The mentions point at the
 * unchanged xml:id, so they stay linked; only the entity tag and its name tag are
 * renamed. Returns a NEW doc, or the SAME doc on a no-op or missing anchor.
 */
export function retypeEntity(doc, id, newType) {
  const el = findEntityElement(doc, id);
  if (!el || el.outerEnd == null) return doc;
  const oldType = ENTITY_TO_TYPE[el.localName];
  const newDesc = TYPE_MAP[newType];
  if (!oldType || !newDesc || oldType === newType) return doc;
  const oldDesc = TYPE_MAP[oldType];

  // Transform only the resolved TEI nodes' QName bytes. A regex over the whole
  // fragment could also rename a same-spelled element in a shadowed namespace.
  const entityName = el.prefix ? `${el.prefix}:${newDesc.entity}` : newDesc.entity;
  const replacements = [{ start: el.stagStart + 1, end: el.stagStart + 1 + el.qname.length, value: entityName }];
  if (el.etagStart != null) {
    replacements.push({ start: el.etagStart + 2, end: el.etagStart + 2 + el.qname.length, value: entityName });
  }
  if (oldDesc.name !== newDesc.name) {
    const nameEl = firstByLocal(el, oldDesc.name);
    if (nameEl) {
      const nameName = nameEl.prefix ? `${nameEl.prefix}:${newDesc.name}` : newDesc.name;
      replacements.push({ start: nameEl.stagStart + 1, end: nameEl.stagStart + 1 + nameEl.qname.length, value: nameName });
      if (nameEl.etagStart != null) {
        replacements.push({ start: nameEl.etagStart + 2, end: nameEl.etagStart + 2 + nameEl.qname.length, value: nameName });
      }
    }
  }
  let frag = doc.raw.slice(el.outerStart, el.outerEnd);
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
    const start = replacement.start - el.outerStart;
    const end = replacement.end - el.outerStart;
    frag = frag.slice(0, start) + replacement.value + frag.slice(end);
  }

  // Remove the old element, then insert the transformed one into the target list.
  let next = spliceDocument(doc, el.outerStart, el.outerEnd, "");
  const ensured = ensureList(next, newType);
  next = ensured.doc;
  if (!ensured.list) return doc; // no standOff anchor: abandon rather than lose the entity
  const at = ensured.list.contentEnd != null ? ensured.list.contentEnd : ensured.list.stagEnd;
  return spliceDocument(next, at, at, docNewline(next) + "      " + frag);
}

/**
 * Confirm an AI-proposed entity while retaining origin and recording acceptance and
 * the confirming person. Reject is just deleteEntity. Returns a NEW doc, or the
 * SAME doc when the entity is absent or carries no AI marker (no-op).
 */
export function confirmEntity(doc, id, responsibility = AI_RESP, confirmer = undefined) {
  const el = findEntityElement(doc, id);
  if (!el || !isPendingProposal(el, responsibility)) return doc;
  return acceptProposal(doc, el, responsibility, confirmer);
}

// ---- authority identifiers (idno) ------------------------------------------

/**
 * Upsert an authority identifier on the entity with xml:id === id, stored as an
 * <idno type="authority">value</idno> child (authority being e.g. GND / GeoNames /
 * Wikidata). The semantics are idempotent:
 *   - an empty/whitespace value removes the matching <idno> (no-op if none exists);
 *   - an existing <idno type="authority"> has its text replaced (no-op if unchanged);
 *   - otherwise a new <idno> is appended after the last idno, else after the name
 *     element, else at the entity's content end.
 * Every path is a single offset splice, so the round-trip stays byte-identical.
 * Returns a NEW doc, or the SAME doc on a no-op / when the entity is not found.
 */
export function setAuthority(doc, id, authority, value) {
  const el = findEntityElement(doc, id);
  if (!el) return doc;
  const authType = String(authority == null ? "" : authority).trim();
  if (!authType) return doc;
  const val = value == null ? "" : String(value).trim();

  const idnos = elementsByLocal(el, "idno");
  const matches = idnos.filter((n) => (getAttr(n, "type") || "") === authType);
  if (matches.length > 1) throw new Error("This entry has multiple identifiers of that type. Edit the intended identifier in XML.");
  const existing = matches[0];

  if (existing) {
    if (!val) {
      if (existing.outerEnd == null) return doc;
      assertUnreferenced(doc, existing, { localOnly: true });
      return spliceDocument(doc, existing.outerStart, existing.outerEnd, "");
    }
    const edits = [];
    patchText(doc, existing, val, edits);
    return applyEdits(doc, edits);
  }

  if (!val) return doc; // nothing to remove, nothing to add

  const idnoName = teiQName(doc, "idno", el);
  const snippet = "<" + idnoName + ' type="' + escapeAttr(authType) + '">' + escapeText(val) + "</" + idnoName + ">";
  const nameEl = firstByLocal(el, TYPE_MAP[ENTITY_TO_TYPE[el.localName]].name);
  let at;
  if (idnos.length && idnos[idnos.length - 1].outerEnd != null) {
    at = idnos[idnos.length - 1].outerEnd;
  } else if (nameEl && nameEl.outerEnd != null) {
    at = nameEl.outerEnd;
  } else if (el.contentEnd != null) {
    at = el.contentEnd;
  } else {
    return doc; // self-closing entity: no place to add a child losslessly
  }
  return spliceDocument(doc, at, at, snippet);
}

// ---- mentions --------------------------------------------------------------

/**
 * The enclosing <name> mention of a text node, found by the bounded ancestor walk
 * the M2.5 projection (edition.js mentionRef) uses: up through intermediate
 * wrappers (e.g. <unclear>, <hi>), stopping at the reading-unit level (p/head/
 * note/body). Projection and mutation must agree on "already linked", or relinking
 * a critically-wrapped mention would nest <name> inside <name> with conflicting
 * refs. Returns the <name> element or null.
 */
function enclosingName(textNode) {
  for (let p = textNode.parent; p && p.type === "element"; p = p.parent) {
    if (isTeiElement(p, "name")) return p;
    if (isTeiElement(p) && (p.localName === "p" || p.localName === "head" || p.localName === "note" || p.localName === "body")) break;
  }
  return null;
}

/**
 * Wrap a reading-text node's content in <name ref="#entityId">...</name> via a
 * splice over [node.start, node.end]. Lossless. If the node is already the sole
 * content of a <name> that already carries this ref, this is a no-op (SAME doc).
 * Returns a NEW doc otherwise.
 */
export function linkMention(doc, textNode, entityId) {
  if (!textNode || textNode.type !== "text") return doc;
  const want = "#" + entityId;
  const nameEl = enclosingName(textNode);
  // The mention text is already inside a <name>: retarget its @ref rather than
  // wrapping a second <name> (which would nest invalidly). A no-op if it already
  // points at this entity.
  if (nameEl) {
    const refAttr = getAttrObjInNamespace(nameEl, null, "ref");
    if (refAttr) return refAttr.value === want ? doc : editAttrValue(doc, refAttr, want);
    // A <name> without @ref: insert one right after the element name.
    const at = nameEl.stagStart + 1 + nameEl.qname.length;
    return spliceDocument(doc, at, at, ' ref="' + escapeAttr(want) + '"');
  }
  if (!isTeiElement(textNode.parent)) return doc;
  const inner = doc.raw.slice(textNode.start, textNode.end);
  const nameName = teiQName(doc, "name", textNode.parent);
  const wrapped = "<" + nameName + ' ref="' + escapeAttr(want) + '">' + inner + "</" + nameName + ">";
  return spliceDocument(doc, textNode.start, textNode.end, wrapped);
}

/**
 * Wrap a SUB-RANGE of a text node's content in <name ref="#entityId">...</name>.
 * relFrom/relTo are raw offsets RELATIVE to the text node's [start, end] (the
 * caller maps display offsets through the entity decoding). Lossless splice.
 * Returns the SAME doc when the range is invalid, whitespace-only, or the node
 * already sits inside a <name> (a sub-range of a linked mention must be
 * retargeted at the existing <name>, never nested).
 */
export function linkMentionRange(doc, textNode, relFrom, relTo, entityId) {
  if (!textNode || textNode.type !== "text") return doc;
  // Inside a <name> already: refuse (SAME doc) instead of nesting conflicting refs.
  if (enclosingName(textNode)) return doc;
  if (!isTeiElement(textNode.parent)) return doc;
  const len = textNode.end - textNode.start;
  if (!Number.isInteger(relFrom) || !Number.isInteger(relTo)) return doc;
  if (relFrom < 0 || relTo > len || relFrom >= relTo) return doc;
  const from = textNode.start + relFrom;
  const to = textNode.start + relTo;
  const inner = doc.raw.slice(from, to);
  if (!inner.trim()) return doc;
  const nameName = teiQName(doc, "name", textNode.parent);
  const wrapped = "<" + nameName + ' ref="' + escapeAttr("#" + entityId) + '">' + inner + "</" + nameName + ">";
  return spliceDocument(doc, from, to, wrapped);
}

/**
 * Wrap a sub-range of a text node in arbitrary TEI markup. `build(inner)`
 * returns the replacement XML for the selected raw slice; the only invariant
 * enforced is that NO reading text is lost: the replacement stripped of tags
 * must equal the original slice byte-for-byte. This is the engine side of the
 * "full TEI flexibility" annotation path (persName with forename/surname,
 * date, term, foreign, hi, any element). Returns the SAME doc on an invalid
 * range, a whitespace-only slice, or a text-losing build.
 */
export function wrapRange(doc, textNode, relFrom, relTo, build) {
  if (!textNode || textNode.type !== "text" || typeof build !== "function") return doc;
  if (!isTeiElement(textNode.parent)) return doc;
  const len = textNode.end - textNode.start;
  if (!Number.isInteger(relFrom) || !Number.isInteger(relTo)) return doc;
  if (relFrom < 0 || relTo > len || relFrom >= relTo) return doc;
  const from = textNode.start + relFrom;
  const to = textNode.start + relTo;
  const inner = doc.raw.slice(from, to);
  if (!inner.trim()) return doc;
  const built = build(inner);
  if (typeof built !== "string") return doc;
  if (built.replace(/<[^>]*>/g, "") !== inner) return doc; // text must survive
  const replacement = qualifyTeiMarkup(built, textNode.parent);
  return replacement == null ? doc : spliceDocument(doc, from, to, replacement);
}

/**
 * Remove the <name> wrapper around a text node (the inverse of linkMention),
 * found with the same bounded ancestor walk. The content survives verbatim;
 * link -> unwrap is byte-identical to never having linked. SAME doc when the
 * node sits in no <name>.
 */
export function unwrapMention(doc, textNode) {
  if (!textNode || textNode.type !== "text") return doc;
  const nameEl = enclosingName(textNode);
  if (!nameEl) return doc;
  if (nameEl.outerStart == null || nameEl.outerEnd == null) return doc;
  if (nameEl.contentStart == null || nameEl.contentEnd == null) return doc;
  const inner = doc.raw.slice(nameEl.contentStart, nameEl.contentEnd);
  return spliceDocument(doc, nameEl.outerStart, nameEl.outerEnd, inner);
}

/**
 * Every element carrying @ref === '#'+entityId. Returns [{ node }] in doc order.
 */
export function findMentions(doc, entityId) {
  const want = "#" + entityId;
  const out = [];
  walk(doc.root, (n) => {
    if (isTeiElement(n)) {
      const ref = getAttrObjInNamespace(n, null, "ref");
      if (ref && ref.value === want) out.push({ node: n });
    }
  });
  for (const group of resolvedSpanGroups(doc)) {
    if (group.type !== "entity") continue;
    for (const range of group.ranges) {
      if (spanEntityId(range) !== entityId) continue;
      out.push({
        node: {
          contentStart: range.start,
          contentEnd: range.end,
          outerStart: range.start,
          outerEnd: range.end,
        },
        span: range.span,
        group: group.el,
      });
    }
  }
  return out;
}

// ---- editorial notes (M3.5) ------------------------------------------------

/**
 * Ensure an element carries an xml:id, injecting a unique one (slugged from base)
 * just after the element name in its start tag when absent. Returns { doc, id }:
 * a NEW doc when injected, the SAME doc when the id already existed.
 */
export function ensureXmlId(doc, el, base) {
  if (!isTeiElement(el)) return { doc, id: null };
  const cur = getXmlId(el);
  if (cur) return { doc, id: cur };
  const id = uniquify(slugify(base) || "ln_1", collectIds(doc));
  const at = el.stagStart + 1 + el.qname.length;
  const next = spliceDocument(doc, at, at, ' xml:id="' + escapeAttr(id) + '"');
  return { doc: next, id };
}

/**
 * Append an editorial <note target="#id">text</note> inside <standOff> (scaffolded
 * if absent). The target must be an existing xml:id (resolve it with addNoteForNode
 * when you only have a reading-text node). Empty text is a no-op (SAME doc).
 * Returns a NEW doc otherwise.
 */
export function addNote(doc, targetId, text, opts = {}) {
  const body = String(text == null ? "" : text).trim();
  if (!body) return doc;
  const ensured = ensureStandOff(doc);
  doc = ensured.doc;
  const standOff = topLevelStandOff(doc);
  if (!standOff) return doc; // element-free input: nothing to anchor to
  const nl = docNewline(doc);
  const ref = targetId ? ' target="#' + escapeAttr(targetId) + '"' : "";
  // opts.resp marks a model-proposed note (the project responsibility id, "#ai" by
  // default); absent for a human-authored note.
  const respAttr = opts.resp ? ' resp="' + escapeAttr(opts.resp) + '"' : "";
  const noteName = teiQName(doc, "note", standOff);
  const snippet = nl + "    <" + noteName + ref + respAttr + ">" + escapeText(body) + "</" + noteName + ">";
  const at = standOff.contentEnd != null ? standOff.contentEnd : standOff.stagEnd;
  return spliceDocument(doc, at, at, snippet);
}

/**
 * Attach a note to a reading-text node, resolving a stable @target in order of
 * preference: the nearest ancestor xml:id, else the line's @facs zone id, else a
 * freshly injected xml:id on the node's enclosing element. Returns a NEW doc (or
 * the SAME doc when text is empty / there is nothing to anchor to).
 */
export function addNoteForNode(doc, textNode, fallbackFacs, text, opts = {}) {
  const body = String(text == null ? "" : text).trim();
  if (!body || !textNode || textNode.type !== "text") return doc;
  let targetId = null;
  const anc = ancestorWithXmlId(textNode);
  if (anc) {
    targetId = getXmlId(anc);
  } else if (fallbackFacs) {
    targetId = fallbackFacs;
  } else {
    let anchor = textNode.parent;
    while (anchor?.type === "element" && !isTeiElement(anchor)) anchor = anchor.parent;
    if (!isTeiElement(anchor)) return doc;
    const r = ensureXmlId(doc, anchor, "ln");
    doc = r.doc;
    targetId = r.id;
  }
  return addNote(doc, targetId, body, opts);
}

/**
 * Index editorial notes by the ids they target: Map<id, string[]>. Walks the
 * TEI-level <standOff>, splits each @target on
 * whitespace, strips the leading '#', and reads the body as the note's decoded
 * text nodes (child markup contributes its text, tags fall away). Notes without
 * @target are skipped unless a containing apparatus entry defines an exact
 * anchor-delimited transcription range.
 */
export function noteIndex(doc) {
  const details = noteDetailIndex(doc);
  return new Map(Array.from(details, ([id, values]) => [id, values.map((detail) => detail.text)]));
}

/**
 * Index notes by target id with the proposal metadata the review UI needs.
 * Values retain the actual note element, language and responsibility. Ranged
 * apparatus notes also retain their containing app. Source order is preserved.
 */
export function noteDetailIndex(doc) {
  const map = new Map();
  const standOff = topLevelStandOff(doc);
  if (!standOff) return map;
  const detailFor = (note, app = null) => ({
    text: textNodes(note).map((text) => textOf(doc, text)).join("").trim(),
    resp: getAttr(note, "resp"),
    lang: getAttrObjInNamespace(note, "http://www.w3.org/XML/1998/namespace", "lang")?.value || null,
    el: note,
    app,
    type: app ? getAttr(app, "type") : null,
  });
  const append = (id, detail) => {
    const values = map.get(id) || [];
    if (!values.some((existing) => existing.el === detail.el)) values.push(detail);
    map.set(id, values);
  };
  for (const note of elementsByLocal(standOff, "note")) {
    const target = getAttr(note, "target");
    if (!target) continue;
    const detail = detailFor(note, isTeiElement(note.parent, "app") ? note.parent : null);
    for (const t of target.split(/\s+/)) {
      const id = t.replace(/^#/, "");
      if (!id) continue;
      append(id, detail);
    }
  }

  const apps = directChildren(standOff, "listApp").flatMap((list) => directChildren(list, "app"));
  if (!apps.length) return map;
  const ids = new Map();
  const words = [];
  walk(doc.root, (node) => {
    if (node.type !== "element") return;
    const id = getXmlId(node);
    if (id) ids.set(id, ids.has(id) ? null : node);
    if (id && isTeiElement(node, "w") && isReadingContext(node)) words.push(node);
  });
  const anchorFor = (value) => {
    const match = /^#([^#\s]+)$/.exec(value || "");
    const node = match ? ids.get(match[1]) : null;
    return isTeiElement(node, "anchor") && isReadingContext(node) ? node : null;
  };
  const ranges = [];
  for (const app of apps) {
    const from = anchorFor(getAttr(app, "from"));
    const to = anchorFor(getAttr(app, "to"));
    if (!from || !to || from.outerEnd >= to.outerStart) continue;
    const details = directChildren(app, "note").map((note) => detailFor(note, app));
    if (details.length) ranges.push({ start: from.outerEnd, end: to.outerStart, details });
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  words.sort((a, b) => a.outerStart - b.outerStart);
  let next = 0;
  let active = [];
  // The sweep visits active intervals only; cost follows the materialized links.
  for (const word of words) {
    if (ids.get(getXmlId(word)) !== word) continue;
    while (next < ranges.length && ranges[next].start < word.outerEnd) active.push(ranges[next++]);
    active = active.filter((range) => range.end > word.outerStart);
    for (const range of active) {
      if (range.start >= word.outerEnd) continue;
      for (const detail of range.details) append(getXmlId(word), detail);
    }
  }
  for (const values of map.values()) values.sort((a, b) => a.el.outerStart - b.el.outerStart);
  return map;
}

/**
 * The DOM-free core of the editor's commit path. Applies a doc -> doc mutation
 * and re-projects: a SAME-doc result (the no-op contract) reports changed false
 * and carries the doc through; a NEW doc is re-parsed into a fresh edition
 * state and note index. The browser integrator and the Node proofs run this
 * exact function.
 */
export function applyMutation(doc, fn) {
  const next = fn(doc);
  if (next === doc) return { changed: false, doc, edition: null, notes: null };
  const edition = parseEdition(next.raw);
  return { changed: true, doc: edition.doc, edition, notes: noteIndex(edition.doc) };
}
