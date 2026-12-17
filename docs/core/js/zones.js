// The zones of a facsimile page and the lines of the text that name them.
// A facsimile may hold tens of megabytes of line polygons, so only the
// surface of the page shown is read, from its start tag to its end, and the
// lines only on the page that holds the caret. Free of the DOM, so the unit
// tests run it as the page does.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";

/**
 * @typedef {{ lineBreak: string, attribute: string, type?: string[] | null }} ZoneOptions the element
 *   whose pointer names the zone of the line after it, the attribute of the
 *   pointer, and the values of zone/@type that are read, every zone where absent
 * @typedef {{ x: number, y: number, width: number, height: number }} Extent
 * @typedef {{ extent: Extent | null, zones: Map<string, string> }} SurfaceZones
 *   the points of each zone by its xml:id, in the coordinates of the extent,
 *   or of the pixels of the image where the surface states none
 */

/** The decoded value of an attribute of the tag at `at`, trimmed, or "". @param {string} text @param {number} at @param {string} name */
function valueAt(text, at, name) {
  const { attribute } = readAttribute(text, at, name);
  return attribute ? decodeValue(text.slice(attribute.valueFrom, attribute.valueTo)).trim() : "";
}

/** The local name of an element name, "" for a prefixed one other than of TEI. @param {string} name */
const local = (name) => (name.includes(":") ? "" : name);

const NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The four corners of ulx, uly, lrx and lry where all are numbers and the box is not empty, else null. @param {string} text @param {number} at */
function box(text, at) {
  const [ulx, uly, lrx, lry] = ["ulx", "uly", "lrx", "lry"].map((name) => valueAt(text, at, name));
  if (![ulx, uly, lrx, lry].every((v) => NUMBER.test(v))) return null;
  const [x1, y1, x2, y2] = [ulx, uly, lrx, lry].map(Number);
  return x2 > x1 && y2 > y1 ? { x1, y1, x2, y2 } : null;
}

/**
 * The zones of the surface whose xml:id is `id`, null where no surface or
 * more than one has it. Only that surface is read: its start tag is looked
 * up by name and its content read tag by tag up to its end. A zone needs
 * points of at least three pairs or a box of ulx, uly, lrx and lry; one with
 * neither is left out, and so is one whose @type is not among `types`.
 * @param {string} text the document with its companions in place
 * @param {string} id
 * @param {string[] | null} [types] the values of zone/@type read, every zone where null
 * @returns {SurfaceZones | null}
 */
export function surfaceZones(text, id, types = null) {
  let start = -1;
  for (let i = text.indexOf("<surface"); i >= 0; i = text.indexOf("<surface", i + 8)) {
    const { tag } = readTag(text, i);
    if (!tag || tag.name !== "surface" || valueAt(text, i, "xml:id") !== id) continue;
    if (start >= 0) return null;
    start = i;
  }
  if (start < 0) return null;
  const { tag } = readTag(text, start);
  if (!tag) return null;
  const extent = box(text, start);
  /** @type {Map<string, string>} */
  const zones = new Map();
  let depth = tag.empty ? 0 : 1;
  let i = tag.to;
  while (depth > 0) {
    i = text.indexOf("<", i);
    if (i < 0) break;
    // Comments, CDATA and processing instructions hold no zone.
    const quiet = text.startsWith("<!--", i) ? "-->" : text.startsWith("<![CDATA[", i) ? "]]>" : text.startsWith("<?", i) ? "?>" : "";
    if (quiet) {
      const close = text.indexOf(quiet, i);
      if (close < 0) break;
      i = close + quiet.length;
      continue;
    }
    if (text.charCodeAt(i + 1) === 0x2f) {
      depth--;
      i = text.indexOf(">", i) + 1 || text.length;
      continue;
    }
    const read = readTag(text, i);
    if (!read.tag) break;
    if (!read.tag.empty) depth++;
    if (local(read.tag.name) === "zone" && (!types || types.includes(valueAt(text, i, "type")))) {
      const zone = valueAt(text, i, "xml:id");
      const points = valueAt(text, i, "points").split(/[\t\n\r ]+/).filter(Boolean);
      const corners = box(text, i);
      if (zone && points.length >= 3 && points.every((p) => /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(p))) zones.set(zone, points.join(" "));
      else if (zone && corners) zones.set(zone, `${corners.x1},${corners.y1} ${corners.x2},${corners.y1} ${corners.x2},${corners.y2} ${corners.x1},${corners.y2}`);
    }
    i = read.tag.to;
  }
  return { extent: extent && { x: extent.x1, y: extent.y1, width: extent.x2 - extent.x1, height: extent.y2 - extent.y1 }, zones };
}

/** The identifiers a pointer attribute of the tag at `at` names by fragment. @param {string} text @param {number} at @param {string} attribute */
function pointers(text, at, attribute) {
  return valueAt(text, at, attribute)
    .split(/[\t\n\r ]+/)
    .filter((p) => p.startsWith("#") && p.length > 1)
    .map((p) => p.slice(1));
}

/**
 * The zones of the lines a selection covers. The line that holds its start
 * names the zones the innermost element around it points to, otherwise those
 * the last line break before it points to, and every element that begins
 * inside the selection adds the zones it points to. Pointers to no zone of
 * the page are passed over.
 * @param {string} text the text of the page from its page break up to the end of the selection
 * @param {number} from the start of the selection in `text`
 * @param {ZoneOptions} options
 * @param {(id: string) => boolean} has whether an identifier is a zone of the page
 * @returns {Set<string>}
 */
export function selectionZones(text, from, { lineBreak, attribute }, has) {
  // A tag cut by the end of the selection cannot be read, and what stands before it still can.
  const { tokens } = scan(text);
  /** @type {string[][]} */
  const open = [];
  /** @type {string[]} */
  let line = [];
  /** @type {Set<string>} */
  const inside = new Set();
  for (const t of tokens) {
    if (t.from >= from) {
      if (t.kind === "start" || t.kind === "empty") for (const id of pointers(text, t.from, attribute).filter(has)) inside.add(id);
      continue;
    }
    // A tag the start of the selection cuts belongs to neither side.
    if (t.to > from) continue;
    if (t.kind === "end") open.pop();
    if (t.kind !== "start" && t.kind !== "empty") continue;
    const named = pointers(text, t.from, attribute).filter(has);
    if (t.kind === "start") open.push(named);
    else if (t.name === lineBreak && named.length) line = named;
  }
  const first = open.findLast((named) => named.length) ?? line;
  return new Set([...first, ...inside]);
}

/**
 * Where the caret may go for a zone chosen in the image: after the tag of
 * each element of the page whose pointer names it. None means that no line
 * of the page points to the zone, several that the zone is not one line.
 * @param {string} page the text of the page from its page break to the next
 * @param {string} id @param {ZoneOptions} options
 * @returns {number[]}
 */
export function zoneTargets(page, id, { attribute }) {
  return scan(page)
    .tokens.filter((t) => (t.kind === "start" || t.kind === "empty") && pointers(page, t.from, attribute).includes(id))
    .map((t) => t.to);
}
