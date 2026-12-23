// The attached document (slot attached): a second TEI file that stays open
// beside the document and holds one entry for each region of a page image,
// with descriptions and the passage of the text the region belongs to. Here
// its entries are read and its edits planned, on the text alone, so the unit
// tests run it as the page does. What decides where the editor writes is read
// with the scanner. A pointer that names nothing is said and never attached
// to a place nearby, and what stands in an entry beside the slot is kept.

import { orderedChange } from "./actions.js";
import { pieceEdits, pieces, shownText } from "./apparatus.js";
import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { elementEnd, readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {{ element: string, attributes?: Record<string, string | null> }} Match an element with these
 *   attribute values; null asks for an element without the attribute
 * @typedef {Match & { label: string, within?: Match, attribute?: string, long?: boolean, many?: boolean, values?: { value: string, label: string }[] }} FieldSlot
 * @typedef {{ name: string, label: string, list: Match, zones: { type: string, subtype?: string }, id: string, digits?: number, template: string[], fields: FieldSlot[], passage: PassageSlot }} KindSlot
 * @typedef {Match & { attribute: string, form: string, optional?: boolean, none?: string }} PassageSlot
 * @typedef {{ label: string, file: string, entry: string, zone: string, sameAs?: string, word: string, kinds: KindSlot[] }} Slot
 *
 * @typedef {{ name: string, from: number, openTo: number, closeFrom: number, to: number, empty: boolean, attrs: Record<string, string>, children: Node[] }} Node
 *   an element with the offsets of its tags; for an empty tag the content lies at its end
 * @typedef {{ index: number, kind: number, id: string, zone: string, same: string, from: number, to: number, node: () => Node }} Entry
 * @typedef {{ text: string, problem: string, lists: ({ openTo: number, from: number } | null)[], entries: Entry[], byZone: Map<string, Entry>, byId: Map<string, Entry> }} Model
 * @typedef {{ from: number, to: number, insert: string }} Change
 * @typedef {{ slot: FieldSlot, value: string, values: string[], editable: boolean, nodes: Node[] }} Field
 * @typedef {{ first: string, last: string }} Range
 * @typedef {{ ranges: Range[], none: boolean, note: string, node: Node | null, rest: string, several: boolean }} Passage
 *   the identifiers of the first and last word of each passage, whether the entry says that there is none, what else its element says, what the attribute holds besides, and whether the entry names more than one
 */

/** The values of the attributes of the tag at `at`, decoded. @param {string} text @param {number} at @returns {Record<string, string>} */
const valuesAt = (text, at) => Object.fromEntries((readTag(text, at).tag?.attributes ?? []).map((a) => [a.name, decodeValue(text.slice(a.valueFrom, a.valueTo)).trim()]));

/** Whether an element is the one a slot names. @param {{ name: string, attrs: Record<string, string> }} el @param {Match} match */
const fits = (el, match) => el.name === match.element && Object.entries(match.attributes ?? {}).every(([name, value]) => (value === null ? !(name in el.attrs) : el.attrs[name] === value));

/** The identifiers a pointer attribute names by fragment, also behind the name of a file. @param {string | undefined} value */
const fragments = (value) => (value ?? "").split(/\s+/).flatMap((p) => (/#./.test(p) ? [p.slice(p.indexOf("#") + 1)] : []));

/** The element at a token with what it holds. @param {import("./lib/xmlscan.js").Scan} s @param {number} at @returns {Node} */
function nodeAt(s, at) {
  /** @type {Node[]} */
  const open = [];
  for (let i = at; ; i++) {
    const tok = s.tokens[i];
    if (tok.kind === "end") {
      const node = /** @type {Node} */ (open.pop());
      node.closeFrom = tok.from;
      node.to = tok.to;
      if (!open.length) return node;
    } else if (tok.kind === "start" || tok.kind === "empty") {
      /** @type {Node} */
      const node = { name: tok.name, from: tok.from, openTo: tok.to, closeFrom: tok.to, to: tok.to, empty: tok.kind === "empty", attrs: valuesAt(s.text, tok.from), children: [] };
      open.at(-1)?.children.push(node);
      if (tok.kind === "start") open.push(node);
      else if (!open.length) return node;
    }
  }
}

/**
 * Reads the entries of an attached document. A text that is not well nested
 * gives a problem and no entries, so nothing is ever written into it.
 * @param {Slot} slot @param {string} text with LF line breaks, as offsets of its edits count them
 * @returns {Model}
 */
export function readAttached(slot, text) {
  const s = scan(text);
  /** @type {Model} */
  const model = { text, problem: "", lists: slot.kinds.map(() => null), entries: [], byZone: new Map(), byId: new Map() };
  const line = (/** @type {number} */ at) => text.slice(0, at).split("\n").length;
  const broken = (/** @type {number} */ at) => ({ ...model, problem: t("sheet.unreadable", { line: line(at) }), lists: slot.kinds.map(() => null), entries: [], byZone: new Map(), byId: new Map() });
  if (s.error) return broken(s.error.at);
  /** @type {{ name: string, kind: number }[]} */
  const open = [];
  for (const [i, tok] of s.tokens.entries()) {
    if (tok.kind === "end") {
      const top = open.pop();
      if (top?.name !== tok.name) return broken(tok.from);
      if (top.kind >= 0) /** @type {any} */ (model.lists[top.kind]).to = tok.from;
      continue;
    }
    if (tok.kind !== "start" && tok.kind !== "empty") continue;
    const parent = open.at(-1);
    let kind = -1;
    if (parent && parent.kind >= 0 && tok.name === slot.entry) {
      const attrs = valuesAt(text, tok.from);
      const zones = fragments(attrs[slot.zone]);
      const end = elementEnd(s, i).end;
      if (!end) return broken(tok.from);
      /** @type {Node | null} */
      let node = null;
      /** @type {Entry} */
      const entry = { index: model.entries.length, kind: parent.kind, id: attrs["xml:id"] ?? "", zone: zones[0] ?? "", same: (slot.sameAs && fragments(attrs[slot.sameAs])[0]) || "", from: tok.from, to: end.to, node: () => (node ??= nodeAt(s, i)) };
      model.entries.push(entry);
      for (const zone of zones) if (!model.byZone.has(zone)) model.byZone.set(zone, entry);
      if (entry.id && !model.byId.has(entry.id)) model.byId.set(entry.id, entry);
    } else if (tok.kind === "start" && slot.kinds.some((k) => k.list.element === tok.name)) {
      const el = { name: tok.name, attrs: valuesAt(text, tok.from) };
      kind = slot.kinds.findIndex((k, n) => !model.lists[n] && fits(el, k.list));
      if (kind >= 0) model.lists[kind] = { from: tok.from, openTo: tok.to };
    }
    if (tok.kind === "start") open.push({ name: tok.name, kind });
  }
  return open.length ? broken(text.length) : model;
}

/** The entry whose texts and passage an entry shows: the one it names as the same, or itself. @param {Model} model @param {Entry} entry */
export const originalOf = (model, entry) => (entry.same ? (model.byId.get(entry.same) ?? null) : entry);

/** The elements of an entry a field or the passage names. @param {Entry} entry @param {Match & { within?: Match }} match */
function found(entry, match) {
  const top = entry.node().children;
  const { within } = match;
  return (within ? top.filter((c) => fits(c, within)).flatMap((c) => c.children) : top).filter((c) => fits(c, match));
}

/** Whether the content of an element is plain text. @param {Model} model @param {Node} node */
const isPlain = (model, node) => !scan(model.text.slice(node.openTo, node.closeFrom)).tokens.length;

/** The lines of a template with its places filled, for an attribute in either quote. @param {KindSlot} kind @param {Record<string, string>} [values] */
const filled = (kind, values) => (values ? kind.template.map((l) => l.replace(/\{(id|zone|page)\}/g, (_, name) => escapeAttribute(values[name]).replaceAll("'", "&apos;"))) : kind.template);

/** The template of a kind, read as an entry, with its places filled where values are given. @param {KindSlot} kind @param {Record<string, string>} [values] */
function templateOf(kind, values) {
  const text = filled(kind, values).join("\n");
  const s = scan(text);
  return { text, node: nodeAt(s, s.tokens.findIndex((x) => x.kind === "start" || x.kind === "empty")) };
}

/** The place among the elements of a template an element of an entry stands for, -1 for none: the one of its name whose attributes agree best. @param {Node[]} children @param {{ name: string, attrs: Record<string, string> }} el */
function placeIn(children, el) {
  let best = -1;
  let score = -Infinity;
  for (const [i, c] of children.entries()) {
    if (c.name !== el.name) continue;
    const names = new Set([...Object.keys(c.attrs), ...Object.keys(el.attrs)]);
    const points = [...names].reduce((sum, n) => sum + (c.attrs[n] === el.attrs[n] ? 1 : n in c.attrs && n in el.attrs ? 0 : -1), 0);
    if (points > score) [best, score] = [i, points];
  }
  return best;
}

/** The place in the template of a kind that holds a field or the passage, -1 for none. @param {KindSlot} kind @param {Match & { within?: Match }} match */
const templatePlace = (kind, match) => templateOf(kind).node.children.findIndex((c) => (match.within ? fits(c, match.within) && c.children.some((x) => fits(x, match)) : fits(c, match)));

/**
 * The fields of an entry: those the template of its kind holds, and any
 * other that has a value. White space of a text is closed up, since a file
 * wraps its lines. A field that several elements answer to, or that holds
 * markup, is shown and not edited.
 * @param {Slot} slot @param {Model} model @param {Entry} entry
 * @returns {Field[]}
 */
export function fieldsOf(slot, model, entry) {
  const kind = slot.kinds[entry.kind];
  return kind.fields.flatMap((field) => {
    const { attribute } = field;
    let nodes = found(entry, field);
    // Among several elements the one with the attribute holds the value.
    if (attribute && nodes.length > 1) nodes = nodes.filter((n, i) => attribute in n.attrs || (i === 0 && !nodes.some((x) => attribute in x.attrs)));
    const values = nodes.map((n) => valueOf(model, n, field));
    const value = values.filter(Boolean).join("; ");
    const place = nodes.length === 1 ? 0 : templatePlace(kind, field);
    if (!value && templatePlace(kind, field) < 0) return [];
    // An element that is there without the one inside it has no form the template could give, so it stays as it is.
    const half = !nodes.length && field.within && entry.node().children.some((c) => fits(c, /** @type {Match} */ (field.within)));
    const editable = (nodes.length < 2 || !!field.many) && (nodes.length > 0 || place >= 0) && !half && (!!attribute || nodes.every((n) => isPlain(model, n)));
    return [{ slot: field, value, values, editable, nodes }];
  });
}

/** The value a field has in an element. @param {Model} model @param {Node} node @param {FieldSlot} field */
const valueOf = (model, node, { attribute }) => (attribute ? (node.attrs[attribute] ?? "") : shownText(model.text.slice(node.openTo, node.closeFrom)));

/** The first field of an entry, which names it in a list, "" where it has none. @param {Slot} slot @param {Model} model @param {Entry} entry */
export function titleOf(slot, model, entry) {
  const [field] = slot.kinds[entry.kind].fields;
  const [node] = found(entry, field);
  return node ? valueOf(model, node, field) : "";
}

/** The two parts around and between the places of a passage form. @param {string} form */
const formParts = (form) => /** @type {[string, string, string]} */ (form.split(/\{first\}|\{last\}/));
/** The value a passage is written as. @param {PassageSlot} slot @param {string} first @param {string} last */
const rangeValue = (slot, first, last) => {
  const [before, between, after] = formParts(slot.form);
  return `${before}${first}${first && last ? between : between.trim()}${last}${after}`;
};

/** What a passage looks like in a value, with or without its words. @param {PassageSlot} slot */
function rangePattern(slot) {
  const [before, between, after] = formParts(slot.form).map((p) => p.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"));
  const id = "([^\\s,;()#]*)";
  return new RegExp(`${before}\\s*#?${id}\\s*${between}\\s*#?${id}\\s*${after}`, "g");
}

/** The passages a value names. @param {PassageSlot} slot @param {string} value @returns {Range[]} */
export const rangesIn = (slot, value) => [...value.matchAll(rangePattern(slot))].map((m) => ({ first: m[1], last: m[2] })).filter((r) => r.first || r.last);

/** The passage an entry names. @param {Slot} slot @param {Model} model @param {Entry} entry @returns {Passage} */
export function passageOf(slot, model, entry) {
  const { passage } = slot.kinds[entry.kind];
  const [node = null, ...others] = found(entry, passage);
  const text = node ? shownText(model.text.slice(node.openTo, node.closeFrom)) : "";
  const value = node?.attrs[passage.attribute] ?? "";
  const ranges = rangesIn(passage, value);
  const none = !ranges.length && !!passage.none && text === passage.none;
  return { ranges, none, note: none ? "" : text, node, rest: value.replace(rangePattern(passage), "").trim(), several: ranges.length > 1 || others.length > 0 };
}

/** The change that sets, or with null removes, an attribute of a tag. @param {Model} model @param {Node} node @param {string} name @param {string | null} value @param {import("./actions.js").AttributeOrder} order @returns {Change[]} */
function attributeEdits(model, node, name, value, order) {
  if ((node.attrs[name] ?? null) === value) return [];
  const { change, reason } = orderedChange(model.text, node.from, name, value === null ? null : (quote) => escapeAttribute(value, quote), order);
  if (reason) throw new Error(reason);
  return change ? [change] : [];
}

/** The edits that give an element a new text, keeping what stays as it is written. @param {Model} model @param {Node} node @param {string} value @returns {Change[]} */
function contentEdits(model, node, value) {
  const next = value.replace(/\s+/g, " ").trim();
  if (node.empty) {
    // An empty tag is opened to take the text.
    const slash = model.text.lastIndexOf("/", node.openTo);
    return next ? [{ from: slash, to: node.openTo, insert: `>${escapeText(next)}</${node.name}>` }] : [];
  }
  const raw = model.text.slice(node.openTo, node.closeFrom);
  if (next === shownText(raw)) return [];
  if (!raw.trim() || !next) return [{ from: node.openTo, to: node.closeFrom, insert: escapeText(next) }];
  // White space is one piece, however the file wraps the line, so a wrap that stays is not touched.
  /** @type {{ from: number, to: number, shown: string }[]} */
  const closed = [];
  for (const p of pieces(raw)) {
    const space = /^\s$/.test(p.shown);
    const last = closed.at(-1);
    if (space && last?.shown === " ") last.to = p.to;
    else if (!space || last) closed.push({ ...p, shown: space ? " " : p.shown });
  }
  if (closed.at(-1)?.shown === " ") closed.pop();
  const edits = pieceEdits(closed, next, node.openTo, closed.at(-1)?.to ?? 0, "\n");
  const kept = edits && withEdits(raw, edits.map((e) => ({ ...e, from: e.from - node.openTo, to: e.to - node.openTo })));
  // A text too different to be compared, or whose kept parts would close to "]]>", is written as a whole.
  return edits && !kept?.includes("]]>") ? edits : [{ from: node.openTo, to: node.closeFrom, insert: escapeText(next) }];
}

/** An element counted from another start. @param {Node} n @param {number} start @returns {Node} */
const shifted = (n, start) => ({ ...n, from: n.from - start, openTo: n.openTo - start, closeFrom: n.closeFrom - start, to: n.to - start, children: n.children.map((c) => shifted(c, start)) });

/** The white space before an element on its line. @param {string} text @param {number} at */
const indentAt = (text, at) => /[ \t]*$/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1, at))?.[0] ?? "";

/**
 * The edit that brings an element of the template into an entry that lacks
 * it, after the elements that stand before it in the template, with `fill`
 * applied to the element as the template writes it, indented by `own`.
 * @param {Slot} slot @param {Model} model @param {Entry} entry @param {string} page the label of its page @param {number} place
 * @param {(text: string, node: Node, own: string) => string} fill
 * @returns {Change[]}
 */
function insertChild(slot, model, entry, page, place, fill) {
  const template = templateOf(slot.kinds[entry.kind], { id: entry.id, zone: entry.zone, page });
  const wanted = template.node.children[place];
  const node = entry.node();
  const before = node.children.findLast((c) => {
    const at = placeIn(template.node.children, c);
    return at >= 0 && at < place;
  });
  const outer = indentAt(model.text, node.from);
  const next = node.children[0];
  const indent = next && /\n/.test(model.text.slice(node.openTo, next.from)) ? indentAt(model.text, next.from) : `${outer}  `;
  const own = indentAt(template.text, wanted.from);
  const text = fill(template.text.slice(wanted.from, wanted.to), shifted(wanted, wanted.from), own).replaceAll(`\n${own}`, `\n${indent}`);
  if (node.empty) {
    const slash = model.text.lastIndexOf("/", node.openTo);
    return [{ from: slash, to: node.openTo, insert: `>\n${indent}${text}\n${outer}</${node.name}>` }];
  }
  const at = before?.to ?? node.openTo;
  return [{ from: at, to: at, insert: `\n${indent}${text}${node.children.length ? "" : `\n${outer}`}` }];
}

/** Changes applied to a text. @param {string} text @param {Change[]} edits */
export const withEdits = (text, edits) => [...edits].sort((a, b) => b.from - a.from).reduce((out, e) => out.slice(0, e.from) + e.insert + out.slice(e.to), text);

/** A piece of a template as the text the planning functions read. @param {string} text @returns {Model} */
const piece = (text) => ({ text, problem: "", lists: [], entries: [], byZone: new Map(), byId: new Map() });

/**
 * The edits that give a field a new value; none where it stays the same. An
 * emptied attribute is removed, an emptied text leaves its element. A field
 * with `many` takes all its values at once: each has an element of its own,
 * and one element stays, empty, where none is left.
 * @param {Slot} slot @param {Model} model @param {Entry} entry @param {FieldSlot} field @param {string | string[]} value
 * @param {import("./actions.js").AttributeOrder} [order] @param {string} [page] the label of the page of the entry, for an element its template names it in
 * @returns {Change[]}
 * @throws {Error} where the field is not edited or the value cannot be written
 */
export function fieldEdits(slot, model, entry, field, value, order = "given", page = "") {
  const now = fieldsOf(slot, model, entry).find((f) => f.slot === field);
  if (!now?.editable) throw new Error(t("sheet.notEditable", { label: field.label }));
  const wanted = [value].flat().map((v) => v.replace(/\s+/g, " ").trim());
  const bad = forbiddenCharacter(wanted.join(""));
  if (bad) throw new Error(t("apparatus.forbidden", { character: bad }));
  const { attribute } = field;
  const set = (/** @type {Model} */ m, /** @type {Node} */ node, /** @type {string} */ v) => (attribute ? attributeEdits(m, node, attribute, v || null, order) : contentEdits(m, node, v));
  if (now.nodes.length && !field.many) return wanted[0] === now.value ? [] : set(model, now.nodes[0], wanted[0]);
  const added = wanted.filter((v) => v && !now.values.includes(v));
  if (now.nodes.length) {
    const { text } = model;
    // An element without a value, or whose value goes, takes an added one; one that is left over goes with its line.
    const free = now.nodes.filter((_, i) => !wanted.includes(now.values[i]));
    /** @type {Change[]} */
    const edits = free.slice(0, added.length).flatMap((n, i) => set(model, n, added[i]));
    const over = free.slice(added.length);
    if (free.length === now.nodes.length && !added.length) edits.push(...set(model, /** @type {Node} */ (over.shift()), ""));
    // An element that says more than the value of its attribute stays without it.
    for (const n of over) edits.push(...(attribute && text.slice(n.openTo, n.closeFrom).trim() ? set(model, n, "") : [{ from: text.slice(0, n.from).trimEnd().length, to: n.to, insert: "" }]));
    const last = /** @type {Node} */ (now.nodes.at(-1));
    const own = `\n${indentAt(text, last.from)}`;
    // A further element has the form of the template, never what the file says of another one.
    const form = templateOf(slot.kinds[entry.kind], { id: entry.id, zone: entry.zone, page });
    const place = form.node.children[templatePlace(slot.kinds[entry.kind], field)];
    const like = place && field.within ? place.children.find((c) => fits(c, field)) : place;
    const blank = like ? form.text.slice(like.from, like.to) : `<${field.element}${Object.entries(field.attributes ?? {}).map(([n, v]) => (v === null ? "" : ` ${n}="${escapeAttribute(v)}"`)).join("")}/>`;
    const more = added.slice(free.length).map((v) => own + withEdits(blank, set(piece(blank), like ? shifted(like, like.from) : nodeAt(scan(blank), 0), v)));
    return more.length ? [...edits, { from: last.to, to: last.to, insert: more.join("") }] : edits;
  }
  if (!added.length) return [];
  return insertChild(slot, model, entry, page, templatePlace(slot.kinds[entry.kind], field), (text, node, own) => {
    const target = field.within ? /** @type {Node} */ (node.children.find((c) => fits(c, field))) : node;
    const each = added.map((v) => withEdits(text.slice(target.from, target.to), set(piece(text.slice(target.from, target.to)), shifted(target, target.from), v)));
    return text.slice(0, target.from) + each.join(`\n${target.from ? indentAt(text, target.from) : own}`) + text.slice(target.to);
  });
}

/**
 * The edits that set the passage of an entry: a range, `null` for a passage
 * not yet named, or "none" for one that was looked for and is not there. The
 * sentence for "none" goes when the entry gets a passage again; any other
 * text of the element stays, but for the sentence that takes its place.
 * @param {Slot} slot @param {Model} model @param {Entry} entry @param {Range | null | "none"} range
 * @param {import("./actions.js").AttributeOrder} [order] @param {string} [page] as in fieldEdits
 * @returns {Change[]}
 * @throws {Error} where the file says more there than the sheet can keep
 */
export function passageEdits(slot, model, entry, range, order = "given", page = "") {
  const { passage } = slot.kinds[entry.kind];
  const now = passageOf(slot, model, entry);
  if (now.several) throw new Error(t("sheet.severalPassages"));
  if (now.rest && !now.ranges.length) throw new Error(t("sheet.otherForm", { text: now.rest }));
  if (now.node && (range === "none" || now.none) && !isPlain(model, now.node)) throw new Error(t("sheet.noteMarked"));
  // The same passage keeps its spelling in the file.
  const [is] = now.ranges;
  if (range && range !== "none" && is?.first === range.first && is.last === range.last) return [];
  const set = (/** @type {Model} */ m, /** @type {Node} */ node, /** @type {boolean} */ said) => {
    const value = node.attrs[passage.attribute];
    const next = range && range !== "none" ? rangeValue(passage, range.first, range.last) : value === undefined ? null : rangeValue(passage, "", "");
    // What the attribute names besides the passage stays.
    const named = now.rest && value !== undefined && next !== null ? value.replace(rangePattern(passage), () => next) : next;
    // A passage without words keeps the form the file already gives it.
    const keep = (range === null || range === "none") && !rangesIn(passage, node.attrs[passage.attribute] ?? "").length;
    return [...(keep ? [] : attributeEdits(m, node, passage.attribute, named, order)), ...(range === "none" ? contentEdits(m, node, passage.none ?? "") : said ? contentEdits(m, node, "") : [])];
  };
  if (now.node) return set(model, now.node, now.none);
  if (range === null) return [];
  return insertChild(slot, model, entry, page, templatePlace(slot.kinds[entry.kind], passage), (text, node) => withEdits(text, set(piece(text), node, false)));
}

/** The identifier the next entry of a kind takes: the highest number in the file and one more. @param {KindSlot} kind @param {Model} model */
export function nextId(kind, model) {
  const [before, after] = kind.id.split("{number}");
  let highest = 0;
  // Every identifier of the file counts, also one of a list the slot does not name.
  for (const [, id] of model.text.matchAll(/\bxml:id\s*=\s*["']([^"']*)/g)) {
    if (!id.startsWith(before) || !id.endsWith(after)) continue;
    const number = id.slice(before.length, id.length - after.length);
    if (/^\d{1,12}$/.test(number)) highest = Math.max(highest, Number(number));
  }
  return `${before}${String(highest + 1).padStart(kind.digits ?? 1, "0")}${after}`;
}

/**
 * The edit that adds an entry for a region: after the last entry of its kind
 * on the same or the nearest page before it, or else before the first one
 * after it, in the order of the pages.
 * @param {Slot} slot @param {Model} model @param {number} kind
 * @param {{ zone: string, page: number, label: string }} region its identifier, the index of its page and the label of that page
 * @param {(zone: string) => number} pageOf the index of the page of a region, -1 for one of another document
 * @returns {{ edits: Change[], id: string }}
 */
export function newEntryEdits(slot, model, kind, region, pageOf) {
  const list = model.lists[kind];
  if (!list) throw new Error(t("sheet.noList", { label: slot.kinds[kind].label }));
  if (model.byZone.has(region.zone)) throw new Error(t("sheet.hasEntry"));
  const id = nextId(slot.kinds[kind], model);
  const lines = filled(slot.kinds[kind], { id, zone: region.zone, page: region.label });
  const same = model.entries.filter((e) => e.kind === kind);
  /** @type {Entry | null} */
  let after = null;
  let nearest = -1;
  let next = null;
  for (const e of same) {
    const page = pageOf(e.zone);
    if (page >= 0 && page <= region.page && page >= nearest) [after, nearest] = [e, page];
    if (page > region.page) next ??= e;
  }
  if (!after && next) {
    const indent = indentAt(model.text, next.from);
    return { edits: [{ from: next.from, to: next.from, insert: `${lines.join(`\n${indent}`)}\n${indent}` }], id };
  }
  after ??= same.at(-1) ?? null;
  // The first entry goes to the end of its list, behind a heading.
  const at = after ? after.to : Math.max(list.openTo, model.text.slice(0, list.to).trimEnd().length);
  const indent = after ? indentAt(model.text, after.from) : `${indentAt(model.text, list.from)}  `;
  const close = !same.length && !/^\s*\n/.test(model.text.slice(at)) ? `\n${indentAt(model.text, list.from)}` : "";
  return { edits: [{ from: at, to: at, insert: `\n${indent}${lines.join(`\n${indent}`)}${close}` }], id };
}

/** Whether a position lies in a comment. @param {string} text @param {number} at */
const inComment = (text, at) => text.lastIndexOf("<!--", at) > text.lastIndexOf("-->", at);

/** The end of the element whose start tag begins at `at`, read in growing windows. @param {string} text @param {number} at */
function endOf(text, at) {
  for (let size = 4096; ; size *= 16) {
    const { end } = elementEnd(text.slice(at, at + size), 0);
    if (end) return at + end.to;
    if (at + size >= text.length) return -1;
  }
}

/**
 * Where the elements with these identifiers stand in a document. One pass
 * looks at every identifier, since a book holds as many as words.
 * @param {string} text @param {Set<string>} ids @param {string} word the element of a word
 * @returns {Map<string, { from: number, to: number, word: boolean, twice: boolean }>}
 */
export function placesOf(text, ids, word) {
  /** @type {Map<string, { from: number, to: number, word: boolean, twice: boolean }>} */
  const out = new Map();
  if (!ids.size) return out;
  /** @type {[number, number][]} */
  const comments = [];
  for (let i = text.indexOf("<!--"); i >= 0; i = text.indexOf("<!--", i + 4)) {
    const close = text.indexOf("-->", i);
    comments.push([i, (i = close < 0 ? text.length : close)]);
  }
  for (const m of text.matchAll(/\bxml:id\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const id = m[1] ?? m[2];
    if (!ids.has(id)) continue;
    const from = text.lastIndexOf("<", m.index);
    const { tag } = readTag(text, from);
    if (!tag?.attributes.some((a) => a.nameFrom === m.index) || comments.some(([a, b]) => a < from && from < b)) continue;
    const before = out.get(id);
    if (before) before.twice = true;
    else out.set(id, { from, to: tag.empty ? tag.to : endOf(text, from), word: tag.name === word, twice: false });
  }
  return out;
}

/** The identifiers the entries name as words. @param {Slot} slot @param {Model} model */
export const wordsNamed = (slot, model) => new Set(model.entries.flatMap((e) => (e.same ? [] : passageOf(slot, model, e).ranges.flatMap((r) => [r.first, r.last]))).filter(Boolean));

/**
 * @typedef {"found" | "empty" | "missing" | "noWord" | "twice"} EndState
 * @typedef {{ first: EndState, last: EndState, reversed: boolean, from: number, to: number, firstAt: number, lastAt: number }} Placed
 *   how each end of a range stands in the document, and the text from the
 *   one to the other, or the one word that is found; -1 without any
 */

/**
 * How a range stands in the open document.
 * @param {Range} range @param {ReturnType<typeof placesOf>} places
 * @returns {Placed}
 */
export function placeRange(range, places) {
  const end = (/** @type {string} */ id) => {
    const at = places.get(id);
    const state = /** @type {EndState} */ (!id ? "empty" : !at || at.to < 0 ? "missing" : at.twice ? "twice" : !at.word ? "noWord" : "found");
    return { state, at: state === "found" ? /** @type {NonNullable<typeof at>} */ (at) : null };
  };
  const [first, last] = [end(range.first), end(range.last)];
  const reversed = !!first.at && !!last.at && last.at.from < first.at.from;
  const from = reversed ? -1 : (first.at ?? last.at)?.from ?? -1;
  const to = reversed ? -1 : (last.at ?? first.at)?.to ?? -1;
  return { first: first.state, last: last.state, reversed, from, to, firstAt: first.at?.from ?? -1, lastAt: last.at?.from ?? -1 };
}

/**
 * The words a selection touches, or the word around a caret.
 * @param {string} text @param {number} from @param {number} to @param {string} word
 * @returns {{ from: number, to: number, id: string }[]}
 */
export function wordsAt(text, from, to, word) {
  const starts = (/** @type {number} */ at) => /[\s/>]/.test(text[at + word.length + 1] ?? "");
  let start = text.lastIndexOf(`<${word}`, from);
  while (start >= 0 && (!starts(start) || inComment(text, start))) start = start ? text.lastIndexOf(`<${word}`, start - 1) : -1;
  if (start < 0) start = text.indexOf(`<${word}`, from);
  /** @type {{ from: number, to: number, id: string }[]} */
  const out = [];
  for (let at = start; at >= 0 && at < Math.max(to, from + 1); ) {
    const { tag } = readTag(text, at);
    if (!tag || !starts(at) || inComment(text, at)) {
      at = text.indexOf(`<${word}`, at + 1);
      continue;
    }
    const end = tag.empty ? tag.to : endOf(text, at);
    if (end < 0) break;
    const [a, b] = [tag.to, tag.empty ? tag.to : text.lastIndexOf("<", end - 1)];
    if (from === to ? a <= from && from <= b : a < to && from < b) out.push({ from: at, to: end, id: valuesAt(text, at)["xml:id"] ?? "" });
    at = text.indexOf(`<${word}`, end);
  }
  return out;
}

/**
 * The region a click chooses among those under the pointer, the smallest
 * first: the smallest, and at the same spot again the next larger one, the
 * smallest once more after the largest.
 * @param {string[]} ids @param {{ x: number, y: number }} spot @param {{ x: number, y: number, id: string } | null} last the click before
 */
export function regionAt(ids, spot, last) {
  const again = last && Math.hypot(last.x - spot.x, last.y - spot.y) <= 4 ? ids.indexOf(last.id) : -1;
  return ids[(again + 1) % ids.length] ?? "";
}

/**
 * The page of each of these zones, by the index of its surface in a facsimile.
 * @param {string} text the document with its facsimile in place @param {Set<string>} zones
 * @returns {Map<string, string>} the xml:id of the surface by the xml:id of the zone
 */
export function surfacesOf(text, zones) {
  /** @type {Map<string, string>} */
  const out = new Map();
  let surface = "";
  for (const m of text.matchAll(/<surface\b[^>]*?\bxml:id\s*=\s*["']([^"']*)["']|\bxml:id\s*=\s*["']([^"']*)["']/g)) {
    if (m[1] !== undefined) surface = m[1];
    else if (zones.has(m[2]) && !out.has(m[2])) out.set(m[2], surface);
  }
  return out;
}

/**
 * What the slot needs beyond its form: a template that is one entry with the
 * places of its identifier and region and with the element of the passage, a
 * form of the passage with both places, and an identifier with a number.
 * @param {Slot} slot @param {{ type: string, subtype?: string[] }[]} zoneKinds the kinds of the slot facsimileZones
 * @returns {{ path: string, key: string, hint: string, values?: Record<string, string> }[]} the texts of the problems by their keys
 */
export function slotProblems(slot, zoneKinds) {
  /** @type {{ path: string, key: string, hint: string, values?: Record<string, string> }[]} */
  const problems = [];
  for (const [i, kind] of slot.kinds.entries()) {
    const path = `kinds[${i}]`;
    const { form, element } = kind.passage;
    if (!(form.indexOf("{first}") >= 0 && form.indexOf("{last}") > form.indexOf("{first}") + 7)) problems.push({ path: `${path}.passage.form`, key: "edition.attachedForm", hint: "edition.attachedFormHint" });
    if (zoneKind(kind, zoneKinds) < 0) problems.push({ path: `${path}.zones`, key: "edition.attachedZones", hint: "edition.attachedZonesHint" });
    else if (slot.kinds.slice(0, i).some((k) => zoneKind(k, zoneKinds) === zoneKind(kind, zoneKinds))) problems.push({ path: `${path}.zones`, key: "edition.attachedShared", hint: "edition.attachedSharedHint" });
    if (kind.id.split("{number}").length !== 2) problems.push({ path: `${path}.id`, key: "edition.attachedId", hint: "edition.attachedIdHint" });
    const text = kind.template.join("\n");
    const s = scan(text);
    const at = s.tokens.findIndex((x) => x.kind === "start" || x.kind === "empty");
    const end = at < 0 || s.error ? null : elementEnd(s, at).end;
    const node = end && end.to === text.trimEnd().length && s.tokens[at].from === 0 ? nodeAt(s, at) : null;
    if (!node || node.name !== slot.entry || node.attrs["xml:id"] !== "{id}" || node.attrs[slot.zone] !== "#{zone}") problems.push({ path: `${path}.template`, key: "edition.attachedTemplate", hint: "edition.attachedTemplateHint", values: { entry: slot.entry, zone: slot.zone, place: "{zone}" } });
    else if (templatePlace(kind, kind.passage) < 0) problems.push({ path: `${path}.template`, key: "edition.attachedPassage", hint: "edition.attachedPassageHint", values: { element } });
  }
  return problems;
}

/** The index of the kind of zones the regions of a kind of entries belong to. @param {KindSlot} kind @param {{ type: string, subtype?: string[] }[]} zoneKinds */
export const zoneKind = (kind, zoneKinds) => zoneKinds.findIndex((z) => z.type === kind.zones.type && (!z.subtype || (kind.zones.subtype !== undefined && z.subtype.includes(kind.zones.subtype))));
