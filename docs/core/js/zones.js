// The zones of a facsimile page and the lines of the text that name them.
// A facsimile may hold tens of megabytes of line polygons, so only the
// surface of the page shown is read, from its start tag to its end, and the
// lines only on the page that holds the caret. Free of the DOM, so the unit
// tests run it as the page does.

import { decodeValue } from "./lib/escape.js";
import { readAttribute, readTag, scan } from "./lib/xmlscan.js";

/**
 * @typedef {{ lineBreak: string, attribute: string, type?: string[] | null, columnBreak?: string }} ZoneOptions the element
 *   whose pointer names the zone of the line after it, the attribute of the
 *   pointer, the values of zone/@type that are read, every zone where absent,
 *   and the element of a column break, where the text has columns
 * @typedef {{ type: string, subtype?: string[], label: string, style: string }} ZoneKind zones drawn
 *   for viewing: their @type, the values of @subtype where not every one, and the name and outline they get
 * @typedef {{ x: number, y: number, width: number, height: number }} Extent
 * @typedef {{ extent: Extent | null, zones: Map<string, string>, regions: { id: string, kind: number, points: string }[] }} SurfaceZones
 *   the points of each line zone by its xml:id and of each further zone with
 *   its xml:id, "" where it has none, and the index of its kind, in the coordinates of the extent, or of the pixels
 *   of the image where the surface states none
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

/** The outline of the zone at `at` as points of an SVG polygon, "" where it states none. @param {string} text @param {number} at */
function pointsAt(text, at) {
  const points = valueAt(text, at, "points").split(/[\t\n\r ]+/).filter(Boolean);
  if (points.length >= 3 && points.every((p) => /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(p))) return points.join(" ");
  const c = box(text, at);
  return c ? `${c.x1},${c.y1} ${c.x2},${c.y1} ${c.x2},${c.y2} ${c.x1},${c.y2}` : "";
}

/**
 * The zones of the surface whose xml:id is `id`, null where no surface or
 * more than one has it. Only that surface is read: its start tag is looked
 * up by name and its content read tag by tag up to its end. A zone needs
 * points of at least three pairs or a box of ulx, uly, lrx and lry; one with
 * neither is left out. One whose @type is among `types` is a line zone and
 * needs an xml:id; any other belongs to the first of `kinds` it fits, and
 * without `types` the zones no kind fits are the line zones.
 * @param {string} text the document with its companions in place
 * @param {string} id
 * @param {string[] | null} [types] the values of zone/@type of the line zones, every zone no kind fits where null
 * @param {ZoneKind[]} [kinds]
 * @returns {SurfaceZones | null}
 */
export function surfaceZones(text, id, types = null, kinds = []) {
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
  /** @type {SurfaceZones["regions"]} */
  const regions = [];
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
    if (local(read.tag.name) === "zone") {
      const type = valueAt(text, i, "type");
      const line = !!types?.includes(type);
      const kind = line || !kinds.length ? -1 : kinds.findIndex((k) => k.type === type && (!k.subtype || k.subtype.includes(valueAt(text, i, "subtype"))));
      const zone = valueAt(text, i, "xml:id");
      if (kind >= 0) {
        const points = pointsAt(text, i);
        if (points) regions.push({ id: zone, kind, points });
      } else if (zone && (line || !types)) {
        const points = pointsAt(text, i);
        if (points) zones.set(zone, points);
      }
    }
    i = read.tag.to;
  }
  return { extent: extent && { x: extent.x1, y: extent.y1, width: extent.x2 - extent.x1, height: extent.y2 - extent.y1 }, zones, regions };
}

/** The area of a polygon given as points of SVG. @param {string} points */
function area(points) {
  const corners = points.split(" ").map((p) => p.split(",").map(Number));
  return Math.abs(corners.reduce((sum, [x, y], i) => sum + x * corners[(i + 1) % corners.length][1] - corners[(i + 1) % corners.length][0] * y, 0)) / 2;
}

/**
 * The zones of a page from the largest to the smallest, -1 as the kind of a
 * line zone. Zones lie inside each other in any order of the file, and
 * drawn in this order the smallest one lies on top, where a pointer meets it.
 * @param {SurfaceZones} surface
 * @returns {SurfaceZones["regions"]}
 */
export function drawingOrder({ zones, regions }) {
  return [...regions, ...[...zones].map(([id, points]) => ({ id, kind: -1, points }))]
    .map((zone) => ({ zone, size: area(zone.points) }))
    .sort((a, b) => b.size - a.size)
    .map(({ zone }) => zone);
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
 * the page do not carry the preceding line's location into the new one. A
 * selection that starts at the head of a column, before its first line
 * break, starts on the line that follows.
 * @param {string} text the text of the page from its page break up to the end of the selection
 * @param {number} from the start of the selection in `text`
 * @param {ZoneOptions} options
 * @param {(id: string) => boolean} has whether an identifier is a zone of the page
 * @param {(missing: boolean) => void} [report] whether the selection starts on an unmapped line
 * @param {string} [ahead] some text after the start of the selection, read at the head of a column
 * @returns {Set<string>}
 */
export function selectionZones(text, from, { lineBreak, attribute, columnBreak }, has, report, ahead = "") {
  // A tag cut by the end of the selection cannot be read, and what stands before it still can.
  const { tokens } = scan(text);
  /** @type {string[][]} */
  const open = [];
  /** @type {string[] | null} null before the first line, empty on a line without a target */
  let line = null;
  /** The index of the column break no line has followed yet, -1 for none. */
  let column = -1;
  /** @type {Set<string>} */
  const inside = new Set();
  for (const [i, t] of tokens.entries()) {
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
    if (t.name === lineBreak) {
      line = named;
      column = -1;
    } else if (columnBreak && t.name === columnBreak) {
      line = null;
      column = i;
    }
  }
  if (column >= 0 && !text.slice(tokens[column].to, from).replace(/<[^>]*>/g, "").trim()) {
    const next = scan(ahead).tokens;
    const at = next.find((t) => t.name === lineBreak && t.kind !== "end");
    if (at && firstText(ahead, next, -1, lineBreak) === null) line = pointers(ahead, at.from, attribute).filter(has);
  }
  const first = open.findLast((named) => named.length) ?? line ?? [];
  report?.(line !== null && first.length === 0);
  return new Set([...first, ...inside]);
}

/**
 * The offset of the first character of text after the token at `i`, or from
 * the start where `i` is -1, null where none stands before the next element
 * `stop`. Tags, comments and white space between are passed over.
 * @param {string} text @param {ReturnType<typeof scan>["tokens"]} tokens @param {number} i @param {string} stop
 */
export function firstText(text, tokens, i, stop) {
  let start = tokens[i]?.to ?? 0;
  for (let j = i + 1; j <= tokens.length; j++) {
    const next = tokens[j];
    const offset = text.slice(start, next?.from ?? text.length).search(/\S/);
    if (offset >= 0) return start + offset;
    if (!next || (next.name === stop && next.kind !== "end")) break;
    start = next.to;
  }
  return null;
}

/**
 * The move that brings a box into view, all in pixels of the view: how far
 * the view goes to the right and down after it is scaled about its middle.
 * Null where the whole box is visible. The view goes no further than needed
 * to show the box with `margin` around it, and is scaled down only where the
 * box does not fit.
 * @param {{ left: number, top: number, right: number, bottom: number }} box
 * @param {{ width: number, height: number }} view @param {number} margin
 */
export function revealMove(box, view, margin) {
  if (box.left >= 0 && box.top >= 0 && box.right <= view.width && box.bottom <= view.height) return null;
  const scale = Math.min(1, (view.width - 2 * margin) / (box.right - box.left), (view.height - 2 * margin) / (box.bottom - box.top));
  /** @param {number} from @param {number} to @param {number} size */
  const shift = (from, to, size) => {
    const [a, b] = [from, to].map((v) => size / 2 + (v - size / 2) * scale);
    return a < margin ? a - margin : b > size - margin ? b - (size - margin) : 0;
  };
  return { scale, dx: shift(box.left, box.right, view.width), dy: shift(box.top, box.bottom, view.height) };
}

/**
 * Where the caret may go for a zone chosen in the image: after the pointing
 * tag or on the first character of its line. None means that no line
 * of the page points to the zone, several that the zone is not one line.
 * @param {string} page the text of the page from its page break to the next
 * @param {string} id @param {ZoneOptions} options
 * @returns {number[]}
 */
export function zoneTargets(page, id, { attribute, lineBreak }) {
  const { tokens } = scan(page);
  const targets = [];
  for (const [i, tag] of tokens.entries()) {
    if (tag.kind !== "start" && tag.kind !== "empty") continue;
    if (!pointers(page, tag.from, attribute).includes(id)) continue;
    // The text view may snap hidden indentation back to the previous word.
    targets.push((tag.name === lineBreak ? firstText(page, tokens, i, lineBreak) : null) ?? tag.to);
  }
  return targets;
}
