// Builds the document index of an edition, the document list the editor
// offers: per document its title, pages, open work as the edition's
// edition.js and action registry define it, and the working state of
// revisionDesc, grouped by the collections of edition.js. The editor reads
// this list instead of every file, so it stays fast with many documents.
//
//   node tools/build-document-index.mjs [DIR] [--list FILE]
//
// DIR is the edition folder, which holds edition/ and data/, by default docs/.
// The index is written where the slot `documents` of edition.js points, by
// default data/index.json; the editor shows the list once that slot names it.
// Without --list every XML file below data/ is a document, in the collection
// named by its first folder; an edition without collections has one, named
// after the edition. FILE lists the documents in the order shown, as
// { documents: [{ objectId, collection, target? }] } with paths relative to DIR,
// for an edition whose files do not lie in their collection's folder.
// Run after imports and commits; a unit test fails when an index is stale.

import { readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadActions } from "../docs/core/js/actions.js";
import { openWorkFor } from "../docs/core/js/openwork.js";
import { acceptanceScope } from "../docs/core/js/scope.js";
import { openSpots } from "../docs/core/js/state.js";

/** The default edition folder. */
export const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));

/**
 * One segment of a path under data/: any letters, spaces included, but no
 * folder separator, no control character, and none of "?", "#" and "%",
 * which an address would read as a query, a fragment or an escape.
 */
const SEGMENT = /^(?!\.{1,2}$)[^/\\?#%\p{Cc}]+$/u;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Title text as the editor shows it: markup dropped, character references resolved. */
function titleText(/** @type {string} */ xml) {
  return xml
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (ref, hex, dec, name) =>
      hex || dec ? String.fromCodePoint(Number.parseInt(hex ?? dec, hex ? 16 : 10)) : (ENTITIES[name] ?? ref),
    )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The path of a listed document relative to the edition folder. The list
 * builds file paths, so its values are checked before use.
 * @param {{ objectId: string, collection: string, target?: string }} d
 */
export function documentPath(d) {
  if (typeof d.objectId !== "string" || !SEGMENT.test(d.objectId)) throw new Error(`Invalid objectId ${d.objectId}`);
  const path = d.target ?? `data/${d.collection}/${d.objectId}.tei.xml`;
  const segments = path.split("/");
  if (segments[0] !== "data" || segments.length < 2 || !segments.slice(1).every((s) => SEGMENT.test(s)) || !path.endsWith(".xml")) {
    throw new Error(`Target ${path} of ${d.objectId} is not an XML file under data/`);
  }
  return path;
}

/** The edition of an edition folder. @param {string} dir */
const editionOf = async (dir) => (await import(pathToFileURL(join(dir, "edition", "edition.js")).href)).default;

/** Where the index of an edition folder lies. @param {string} [dir] */
export async function indexFileOf(dir = DOCS) {
  return join(dir, (await editionOf(dir)).documents ?? "data/index.json");
}

/**
 * Every XML file below data/ of an edition folder, as a list entry: in the
 * collection its first folder names, or in the one collection of an edition
 * that names none.
 * @param {string} dir @param {string | null} only the key of that one collection
 */
function scanned(dir, only) {
  const data = join(dir, "data");
  /** @param {string} at @returns {string[]} */
  const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(at, d.name)) : d.name.endsWith(".xml") ? [join(at, d.name)] : []));
  return walk(data)
    .map((f) => relative(dir, f).split(sep).join("/"))
    .sort()
    .map((path) => {
      const collection = only ?? (path.split("/").length > 2 ? path.split("/")[1] : "");
      return { objectId: /** @type {string} */ (path.split("/").pop()).replace(/(?:\.tei)?\.xml$/, ""), collection, target: path };
    });
}

/**
 * The text the index of an edition folder must have for its files.
 * @param {string} [dir] the edition folder
 * @param {{ list?: string, entries?: { objectId: string, collection: string, target?: string }[] }} [options]
 *   a file listing the documents, or the listed documents themselves
 */
export async function buildIndex(dir = DOCS, { list, entries: given } = {}) {
  const source = await editionOf(dir);
  const named = !!source.collections?.length;
  const configured = named ? source.collections : [{ key: "documents", label: source.name }];
  const collections = configured.map((/** @type {{ key: string, label: string }} */ { key, label }) => ({ key, label, documents: /** @type {any[]} */ ([]) }));
  const entries = given ?? (list ? JSON.parse(await readFile(list, "utf8")).documents : scanned(dir, named ? null : "documents"));
  // Open work as the editor counts it, from the same action registry.
  const actions = source.actions ? loadActions(JSON.parse(await readFile(join(dir, source.actions), "utf8"))) : [];
  const openWork = openWorkFor(actions, source.openWork);
  const scope = acceptanceScope(source.acceptance);
  // The editor tells documents apart by their object id and opens them by path, so each stands once.
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const d of entries) {
    const collection = collections.find((c) => c.key === d.collection);
    const path = documentPath(d);
    if (!collection) throw new Error(`${path} lies in no collection of the edition (${collections.map((c) => c.key).join(", ")})`);
    for (const key of [`objectId ${d.objectId}`, `path ${path}`]) {
      if (seen.has(key)) throw new Error(`The ${key} stands twice, for ${seen.get(key)} and ${path}`);
      seen.set(key, path);
    }
    const xml = await readFile(join(dir, path), "utf8");
    // The first title, the one of titleStmt, names the document.
    const raw = /<title\b[^>]*>([\s\S]*?)<\/title>/.exec(xml)?.[1];
    const title = raw ? titleText(raw) : d.objectId;
    // Read as the editor reads it, so the list and the editor agree.
    const status = scope.status(xml) || "draft";
    const shelfmark = /<idno\b[^>]*\btype="shelfmark"[^>]*>([^<]*)<\/idno>/.exec(xml)?.[1]?.trim() ?? "";
    const open = openSpots(xml, openWork).length;
    const pages = xml.match(/<pb\b/g)?.length ?? 0;
    collection.documents.push({ path, objectId: d.objectId, shelfmark, title, pages, open, status });
  }
  return `${JSON.stringify({ collections }, null, 2)}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values, positionals } = parseArgs({ options: { list: { type: "string" } }, allowPositionals: true });
  const dir = resolve(positionals[0] ?? DOCS);
  const text = await buildIndex(dir, { list: values.list && resolve(values.list) }).catch((/** @type {Error} */ err) => {
    console.error(err.message);
    process.exit(1);
  });
  const file = await indexFileOf(dir);
  await writeFile(file, text);
  const { collections } = JSON.parse(text);
  console.log(`${relative(process.cwd(), file)}: ${collections.map((/** @type {any} */ c) => `${c.key} ${c.documents.length}`).join(", ")}`);
  if (!(await editionOf(dir)).documents) console.log(`The editor shows the list once edition/edition.js names it: documents: "data/index.json"`);
}
