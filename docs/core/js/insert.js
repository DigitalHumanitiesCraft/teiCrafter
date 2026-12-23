// New text together with its element (the slot insertions): a sign that
// stands in an element of its own, as a punctuation mark or one the editors
// supply, and a new word. A form of the edition names the elements around the
// text from the outside in and where they stand, beside a word or in it, and
// this module finds the place, writes the form as the file lays out its
// words, and takes it back. A sign with a form is never written as a bare
// letter of a word, so a sign of the source and one of the editors stay
// apart. Every command returns its changes or the reason it writes nothing.
// Free of the DOM, so the unit tests run it as the page does.

import { decodeValue, escapeAttribute, escapeText, forbiddenCharacter } from "./lib/escape.js";
import { readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";
import { idsOf, lineBreakBeforeIn, normalisedSpelling, unitAround, windowedInStep } from "./words.js";

/**
 * @typedef {import("./words.js").TextLike} TextLike
 * @typedef {import("./words.js").Unit} Unit
 * @typedef {import("./words.js").Change} Change
 * @typedef {{ name: string, label: string, values: { value: string, label: string }[] }} Asked an attribute whose value the person chooses
 * @typedef {{ element: string, attributes?: Record<string, string>, id?: boolean, ask?: Asked[] }} FormElement
 *   `{text}` in an attribute stands for the text, `{normalised}` for it in
 *   the spelling of words.normalised; `id` gives the element an identifier
 * @typedef {{ label: string, place: "beside" | "inside", elements: FormElement[], text?: boolean, counts?: boolean }} Form
 *   `text` offers the form for a text the person types, `counts` makes the
 *   text part of the readings of the word it stands in
 * @typedef {{ sign: string, label: string, form?: string, typed?: boolean }} Sign
 * @typedef {{ label: string, form?: string, signs: Sign[] }} Group
 * @typedef {{ groups?: Group[], forms?: Record<string, Form>, within?: string[], exchange?: import("./exchange.js").Exchange }} Insertions the slot insertions of the edition
 * @typedef {{
 *   words?: import("./words.js").WordsConfig | null, view: import("./words.js").WordView,
 *   leaves: (name: string) => boolean, order?: import("./actions.js").AttributeOrder, block?: boolean,
 *   reserved?: import("./words.js").ReservedRead, forms?: Record<string, Form>,
 * }} Context `forms` are all forms of the slot, `leaves` says which elements a new sign beside a word leaves
 *   behind at their edge
 * @typedef {{ changes: Change[], head: number, note?: string } | { refused: string }} Inserted `head` is the caret in the text after the changes
 * @typedef {{ sign: string, label: string, form: string, typed: boolean, group: string }} Entry a sign with the form it is written in
 * @typedef {{ edge: "before" | "after" | "inside" | "none", unit: Unit | null }} Spot
 */

/** The event of a sign chosen as a plain character: typing that is not read for the forms again. */
export const PLAIN_SIGN = "input.type.sign";
const SPACE = /[ \t\r\n]/;
/** How far a tag beside a place is read. */
const REACH = 8192;

/** The first place from `pos` in direction `dir` with no white space on that side. @param {TextLike} doc @param {number} pos @param {number} dir */
export function pastSpace(doc, pos, dir) {
  let at = pos;
  while (dir > 0 ? at < doc.length && SPACE.test(doc.sliceString(at, at + 1)) : at > 0 && SPACE.test(doc.sliceString(at - 1, at))) at += dir;
  return at;
}

/**
 * The tag next to a place, with only white space between, or null where text,
 * a comment or the end of the document stands there.
 * @param {TextLike} doc @param {number} pos @param {number} dir 1 for the tag after it, -1 for the one before
 * @returns {{ from: number, to: number, name: string, kind: "start" | "end" | "empty" } | null}
 */
function tagBeside(doc, pos, dir) {
  const at = pastSpace(doc, pos, dir);
  const text = dir > 0 ? doc.sliceString(at, at + REACH) : doc.sliceString(Math.max(0, at - REACH), at);
  const from = dir > 0 ? 0 : text.lastIndexOf("<");
  if (from < 0 || text[from] !== "<") return null;
  const base = dir > 0 ? at : at - text.length;
  const end = /^<\/([^\s>]+)\s*>/.exec(text.slice(from));
  const { tag } = end ? { tag: { to: from + end[0].length, name: end[1], empty: false } } : readTag(text, from);
  if (!tag || (dir < 0 && tag.to !== text.length)) return null;
  return { from: base + from, to: base + tag.to, name: tag.name, kind: end ? "end" : tag.empty ? "empty" : "start" };
}

/** The first place from `pos` in direction `dir` past white space, comments and processing instructions. @param {TextLike} doc @param {number} pos @param {number} dir */
function pastQuiet(doc, pos, dir) {
  for (let at = pos; ; ) {
    at = pastSpace(doc, at, dir);
    const text = dir > 0 ? doc.sliceString(at, at + REACH) : doc.sliceString(Math.max(0, at - REACH), at);
    const [open, close] = [["<!--", "-->"], ["<?", "?>"]].find(([a, b]) => (dir > 0 ? text.startsWith(a) : text.endsWith(b))) ?? [];
    if (!open || !close) return at;
    const end = dir > 0 ? text.indexOf(close, open.length) : text.lastIndexOf(open);
    if (end < 0) return at;
    at += dir > 0 ? end + close.length : end - text.length;
  }
}

/** Farther than this no element of paired readings ends. */
const FAR = 1 << 20;
/**
 * Whether a place between tags stands between the children of an element
 * whose children are readings (words.firstChild), where anything new would
 * count as one of them. The element around the place is the one whose end tag
 * is the first after it without a start tag of its own.
 * @param {TextLike} doc @param {number} pos @param {string[]} names
 */
function betweenReadings(doc, pos, names) {
  if (!names.length) return false;
  for (let reach = REACH; ; reach *= 8) {
    let depth = 0;
    for (const tok of scan(doc.sliceString(pos, Math.min(doc.length, pos + reach))).tokens) {
      if (tok.kind === "start") depth++;
      else if (tok.kind === "end" && --depth < 0) return names.includes(tok.name);
    }
    if (pos + reach >= doc.length || reach >= FAR) return false;
  }
}

/**
 * The place outside the elements that end (`dir` 1) or begin (-1) at `pos`,
 * as far as `leaves` lets go of them, and never between two readings.
 * @param {TextLike} doc @param {number} pos @param {number} dir @param {(name: string) => boolean} leaves @param {string[]} [readings] the elements that hold them (words.firstChild)
 */
export function outward(doc, pos, dir, leaves, readings = []) {
  let at = pos;
  let out = pos;
  for (;;) {
    const tag = tagBeside(doc, pastQuiet(doc, at, dir), dir);
    if (!tag || tag.kind !== (dir > 0 ? "end" : "start") || !leaves(tag.name)) return out;
    at = dir > 0 ? tag.to : tag.from;
    if (!betweenReadings(doc, at, readings)) out = at;
  }
}

/** The line of the text around `pos`: what stands before and after it. @param {TextLike} doc @param {number} pos */
export function lineAround(doc, pos) {
  let a = pos;
  while (a > 0 && doc.sliceString(a - 1, a) !== "\n") a--;
  let b = pos;
  while (b < doc.length && doc.sliceString(b, b + 1) !== "\n") b++;
  return { from: a, before: doc.sliceString(a, pos), after: doc.sliceString(pos, b) };
}
export const indentOf = (/** @type {string} */ line) => /** @type {RegExpExecArray} */ (/^[ \t]*/.exec(line))[0];

/** The indentation one level adds in this file, read from the nearest line before that holds a start tag alone and the line after it. @param {TextLike} doc @param {number} lineFrom */
export function stepAt(doc, lineFrom) {
  const lines = doc.sliceString(Math.max(0, lineFrom - 65536), lineFrom).split("\n");
  for (let i = lines.length - 2; i >= 0; i--) {
    const [own, inner] = [indentOf(lines[i]), indentOf(lines[i + 1])];
    if (inner.length > own.length && inner.startsWith(own) && /^\s*<[^/!?][^<>]*[^/<>]>\s*$/.test(lines[i])) return inner.slice(own.length);
  }
  return "  ";
}

/** A start tag with these attributes in the order of the edition. @param {string} element @param {[string, string][]} attributes @param {import("./actions.js").AttributeOrder} [order] */
export function startTag(element, attributes, order = "given") {
  const list = order === "alphabetical" ? [...attributes].sort(([m], [n]) => (m < n ? -1 : 1)) : attributes;
  return `<${element}${list.map(([n, v]) => ` ${n}="${escapeAttribute(v)}"`).join("")}>`;
}

/**
 * Identifiers for new elements at a place, from a function of the edition
 * (words.newId unless `make` is another), each counted as given for the next,
 * also at another place. `refused` says why none may be written, `note` that
 * the indices of the other files are not known.
 * @param {TextLike} doc @param {Unit | null} unit the word beside the place @param {number} at @param {Context} ctx @param {import("./words.js").WordsConfig["newId"]} [make]
 */
export function newIds(doc, unit, at, { words, view, reserved }, make = words?.newId) {
  /** @type {string[] | null} */
  let given = null;
  let text = "";
  const ids = {
    refused: "",
    note: "",
    /** @param {number} [place] @param {Record<string, string> | null} [lineBreak] the attributes of the line break before it, where the edit itself wrote that one */
    next(place = at, lineBreak = lineBreakBeforeIn(doc, place, view.lineBreak)?.attrs ?? null) {
      text ||= doc.sliceString(0, doc.length);
      given ??= idsOf(text, (s) => scan(s).tokens);
      const beside = unit && /\sxml:id\s*=\s*["']([^"']*)/.exec(doc.sliceString(unit.from, unit.startTo))?.[1];
      const id = make?.({ id: beside ?? "", lineBreak, ids: given, text, reserved: reserved?.value ?? null }) ?? null;
      const why = reserved?.value ? "" : (reserved?.why ?? "");
      // The edition refuses an identifier it cannot prove free, so nothing is written under one.
      if (id === false) ids.refused = [t("insert.noFreeId"), why].filter(Boolean).join(" ");
      if (!id) return null;
      given.push(id);
      if (why) ids.note = t("insert.idUnknown", { why });
      return id;
    },
  };
  return ids;
}

/** Where a caret stands to the word or mark around it. @param {TextLike} doc @param {number} pos @param {Context} ctx @returns {Spot} */
export function spotAt(doc, pos, { words, view }) {
  const unit = words ? unitAround(doc, pos, words, view, { includeTags: true }) : null;
  if (!unit) return { edge: "none", unit: null };
  if (unit.textFrom < 0 || pos >= unit.textTo) return { edge: "after", unit };
  return { edge: pos <= unit.textFrom ? "before" : "inside", unit };
}

/** Whether a form stands at a spot: beside a word at its edge, in a word anywhere in it. @param {Form} form @param {Spot} spot */
export const fits = (form, { edge, unit }) => edge === "none" || (form.place === "inside" ? !!unit?.word : edge !== "inside");

/** The name a chosen value goes by: two elements of a form may ask for the same attribute. @param {number} i the element of the form @param {string} name */
export const askedKey = (i, name) => `${i}:${name}`;

/**
 * The elements one of the forms wrote around the text at a place, or null
 * where the caret stands within the text or in other elements.
 * @param {TextLike} doc @param {number} pos @param {Form[]} forms @param {Unit | null} unit the word or mark the elements must hold whole
 * @returns {{ at: number } | null} `at` outside them, on the side of the caret
 */
function outOfForm(doc, pos, forms, unit) {
  const back = doc.sliceString(Math.max(0, pos - REACH), pos);
  const ahead = doc.sliceString(pos, pos + REACH);
  const held = [back.slice(back.lastIndexOf(">") + 1), ahead.slice(0, Math.max(0, ahead.indexOf("<")))];
  const first = !held[0].trim();
  if (!first && held[1].trim()) return null;
  for (const { elements } of forms) {
    let from = pos - held[0].length;
    let to = pos + held[1].length;
    const all = [...elements].reverse().every((element) => {
      const [open, close] = [tagBeside(doc, pastQuiet(doc, from, -1), -1), tagBeside(doc, pastQuiet(doc, to, 1), 1)];
      if (open?.kind !== "start" || close?.kind !== "end" || open.name !== element.element || !carries(doc, open, element)) return false;
      [from, to] = [open.from, close.to];
      return true;
    });
    if (all && (!unit || (from <= unit.from && to >= unit.to))) return { at: first ? from : to };
  }
  return null;
}

/**
 * Writes a text in a form at a place. A caret beside a word places a form
 * for "beside" outside the word and outside the marks that end or begin
 * there, a caret at the edge of a text a form wrote always outside that form, and a form for "inside" at the caret in it.
 * @param {TextLike} doc with line breaks as \n @param {number} pos @param {Form} form
 * @param {string} text @param {Context} ctx @param {Record<string, string>} [attrs] the values the person chose, by askedKey
 * @returns {Inserted}
 */
export function insertForm(doc, pos, form, text, ctx, attrs = {}) {
  const { words, view, block = false, order = "given" } = ctx;
  const spot = spotAt(doc, pos, ctx);
  if (!fits(form, spot)) return { refused: t(form.place === "inside" ? "insert.onlyInside" : "insert.onlyBeside", { label: form.label }) };
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { refused: t("insert.noText") };
  const wordAt = words ? form.elements.findIndex((e) => e.element === words.element) : -1;
  if (parts.length > 1 && words && wordAt < 0) return { refused: t("insert.oneWord", { label: form.label }) };
  const texts = wordAt < 0 ? [text.trim()] : parts;
  const bad = forbiddenCharacter(text);
  if (bad) return { refused: t("insert.forbidden", { code: bad }) };

  const { unit } = spot;
  const inside = form.place === "inside" && !!unit;
  const leaves = (/** @type {string} */ name) => (inside ? name !== words?.element : ctx.leaves(name));
  const before = spot.edge === "before";
  let at = pos;
  if (inside) {
    if (spot.edge === "after") at = pastSpace(doc, unit.endFrom, -1);
    else if (before) at = pastSpace(doc, unit.startTo, 1);
    else {
      at = outward(doc, pos, 1, leaves, words?.firstChild);
      if (at === pos) at = outward(doc, pos, -1, leaves, words?.firstChild);
    }
  } else {
    const own = outOfForm(doc, unit ? (before ? unit.textFrom : Math.max(unit.textTo, unit.startTo)) : pos, [form, ...Object.values(ctx.forms ?? {})], unit);
    if (own) at = own.at;
    if (unit) at = before ? outward(doc, own?.at ?? unit.from, -1, leaves, words?.firstChild) : outward(doc, own?.at ?? unit.to, 1, leaves, words?.firstChild);
  }

  // The layout: the lines of the words in the file, or nothing around the new element where they share a line.
  const outer = unit && at === unit.to ? unit.from : at;
  const start = lineAround(doc, inside ? unit.from : outer);
  const beside = lineAround(doc, at);
  const blank = (/** @type {string} */ s) => !s.replace(/<[^>]*>/g, "").trim() && !(words && new RegExp(`<(?:${[words.element, words.punctuation].filter(Boolean).join("|")})[\\s>/]`).test(s));
  const ownLines = !inside && (before ? !start.before.trim() && !lineAround(doc, unit?.to ?? at).after.trim() : blank(beside.before.slice(unit && at === unit.to ? beside.before.length : 0)) && !beside.after.trim() && blank(start.before));
  // The block form is for words that fill their lines; elsewhere the new elements stand in the line as well.
  const lined = block && (inside ? !start.before.trim() && !lineAround(doc, unit.to).after.trim() : ownLines);
  const indent = indentOf(start.before);
  const step = stepAt(doc, start.from);

  const ids = newIds(doc, unit, at, ctx);
  /** The offset of the end of the text in what is written. */
  let caret = 0;
  /** One element of the form with what it holds. @param {number} i @param {string[]} held @param {string} margin @returns {string} */
  const write = (i, held, margin) => {
    if (i === form.elements.length) return escapeText(held.join(" "));
    const { element, attributes = {}, id = false, ask = [] } = form.elements[i];
    return (i === wordAt ? held : [held.join(" ")])
      .map((own) => {
        const list = new Map(Object.entries(attributes).map(([n, v]) => [n, v.replace(/\{(text|normalised)\}/g, (_, as) => (as === "text" ? own : words ? normalisedSpelling(own, words) : own))]));
        for (const { name } of ask) if (attrs[askedKey(i, name)]) list.set(name, attrs[askedKey(i, name)]);
        const minted = id ? ids.next() : null;
        if (minted) list.set("xml:id", minted);
        const open = startTag(element, [...list], order);
        const lines = lined && i + 1 < form.elements.length;
        const content = write(i + 1, i === wordAt ? [own] : held, margin + step);
        return lines ? `${open}\n${margin}${step}${content}\n${margin}</${element}>` : `${open}${content}</${element}>`;
      })
      .join(ownLines || lined ? `\n${margin}` : " ");
  };

  /** @type {Change[]} */
  const changes = [];
  let insert;
  if (inside) {
    let depth = 1;
    for (const tok of scan(doc.sliceString(unit.startTo, at)).tokens) depth += tok.kind === "start" ? 1 : tok.kind === "end" ? -1 : 0;
    const margin = indent + step.repeat(depth);
    // In the block form an element follows its neighbouring tag on a line of its own and a letter without one.
    const markup = write(0, texts, margin);
    const next = doc.sliceString(at, at + 2);
    const lead = lined && doc.sliceString(at - 1, at) === ">" ? `\n${margin}` : "";
    const trail = lined && next[0] === "<" ? `\n${next === "</" ? margin.slice(0, margin.length - step.length) : margin}` : "";
    insert = lead + markup + trail;
    caret = lead.length + markup.length;
    changes.push({ from: at, to: at, insert });
    if (form.counts && words) changes.push(...windowedInStep(doc, unit, [{ from: at, to: at, insert }], words, view));
  } else {
    const markup = write(0, texts, indent);
    const isWord = wordAt >= 0;
    // A new word is parted from the words beside it, a sign stands at its word.
    const lead = isWord && at > 0 && (unit ? !SPACE.test(doc.sliceString(at - 1, at)) && tagBeside(doc, at, -1)?.kind === "end" : false) ? " " : "";
    if (ownLines) insert = before ? `${markup}\n${indent}` : `\n${indent}${markup}`;
    else insert = `${lead}${markup}${isWord && (before ? unit?.word : !SPACE.test(doc.sliceString(at, at + 1)) && tagBeside(doc, at, 1)?.name === words?.element && tagBeside(doc, at, 1)?.kind === "start") ? " " : ""}`;
    const last = escapeText(texts[texts.length - 1]);
    caret = insert.lastIndexOf(`${last}</`) + last.length;
    changes.push({ from: at, to: at, insert });
  }
  if (ids.refused) return { refused: ids.refused };
  const shift = changes.reduce((n, c) => (c !== changes[0] && c.from < at ? n + c.insert.length - (c.to - c.from) : n), 0);
  return { changes, head: at + shift + caret, ...(ids.note ? { note: ids.note } : {}) };
}

/** The signs of the slot in its order, `form` "" for a plain one. @param {Insertions} slot @returns {Entry[]} */
export const entriesOf = (slot) => (slot.groups ?? []).flatMap((g) => g.signs.map((s) => ({ sign: s.sign, label: s.label, form: s.form ?? g.form ?? "", typed: !!s.typed, group: g.label })));

/**
 * What a typed or pasted text means where the edition has forms: null where
 * it holds no sign with a form, the one entry that typing writes (`typed`),
 * the entries a person chooses from where none is written by typing alone, or
 * why it is not written. A sign inside a longer text would become a letter
 * of the word, so that text is refused, unless the text it replaces held it.
 * @param {TextLike} doc @param {number} pos @param {string} raw @param {string} replaced the part of the file it replaces @param {boolean} several whether the edit writes at several places
 * @param {Insertions} slot @param {Context} ctx
 * @returns {null | { refused: string } | { entry: Entry } | { choose: Entry[] }}
 */
export function readTyped(doc, pos, raw, replaced, several, slot, ctx) {
  const all = entriesOf(slot);
  const own = all.filter((e) => e.form && e.sign === raw);
  if (!own.length || several) {
    const times = (/** @type {string} */ text, /** @type {string} */ sign) => text.split(sign).length;
    const held = all.find((e) => e.form && times(raw, e.sign) > (replaced.includes("<") ? 1 : times(replaced, e.sign)));
    return held ? { refused: t("insert.inText", { sign: held.sign }) } : null;
  }
  if (replaced) return { refused: t("insert.overSelection", { sign: raw }) };
  const spot = spotAt(doc, pos, ctx);
  const here = own.filter((e) => fits(formOf(slot, e), spot));
  const plain = all.filter((e) => !e.form && e.sign === raw);
  if (!here.length && !plain.length) return { refused: t(own.every((e) => formOf(slot, e).place === "beside") ? "insert.signBeside" : "insert.signInside", { sign: raw }) };
  const typed = here.filter((e) => e.typed);
  return typed.length === 1 ? { entry: typed[0] } : { choose: [...here, ...plain] };
}

/** The form of an entry. @param {Insertions} slot @param {Entry} entry @returns {Form} */
export const formOf = (slot, entry) => /** @type {Record<string, Form>} */ (slot.forms)[entry.form];

/** Whether a start tag has the fixed attributes of an element of a form and no others but those the form asks for, so that no statement of a person or of the source goes with it. @param {TextLike} doc @param {{ from: number, to: number }} tag @param {FormElement} element */
export function carries(doc, tag, { attributes = {}, ask = [], id = false }) {
  const text = doc.sliceString(tag.from, tag.to);
  const has = readTag(text, 0).tag?.attributes ?? [];
  const known = new Set([...Object.keys(attributes), ...ask.map((a) => a.name), ...(id ? ["xml:id"] : [])]);
  return has.every((x) => known.has(x.name)) && Object.entries(attributes).every(([n, v]) => has.some((x) => x.name === n && (v.includes("{") || text.slice(x.valueFrom, x.valueTo) === escapeAttribute(v))));
}

/**
 * The name of the element that ends (`dir` 1) or begins (-1) beside a place
 * with nothing but empty elements between, "" where a comment or another
 * construct hides it, or null where text or an element with content stands
 * there.
 * @param {TextLike} doc @param {number} pos @param {number} dir
 */
function edgeOf(doc, pos, dir) {
  for (let at = pos; ; ) {
    const tag = tagBeside(doc, at, dir);
    if (!tag) {
      const next = pastSpace(doc, at, dir);
      return (dir > 0 ? doc.sliceString(next, next + 1) === "<" : doc.sliceString(next - 1, next) === ">") ? "" : null;
    }
    const past = dir > 0 ? tag.to : tag.from;
    if (tag.kind === (dir > 0 ? "end" : "start")) return tag.name;
    if (tag.kind !== "empty") {
      const mate = tagBeside(doc, past, dir);
      if (mate?.name !== tag.name || mate.kind !== (dir > 0 ? "end" : "start")) return null;
      at = dir > 0 ? mate.to : mate.from;
    } else at = past;
  }
}

/** The text at a place up to the next tag, behind the tags that end (`dir` -1) or begin (1) there. @param {TextLike} doc @param {number} pos @param {number} dir */
function textBeside(doc, pos, dir) {
  let at = pos;
  if (SPACE.test(dir < 0 ? doc.sliceString(pos - 1, pos) : doc.sliceString(pos, pos + 1))) return null;
  for (let tag = tagBeside(doc, at, dir); tag?.kind === (dir < 0 ? "end" : "start"); tag = tagBeside(doc, at, dir)) at = dir < 0 ? tag.from : tag.to;
  at = pastSpace(doc, at, dir);
  const text = dir < 0 ? doc.sliceString(Math.max(0, at - 64), at) : doc.sliceString(at, at + 64);
  const own = dir < 0 ? text.slice(text.lastIndexOf(">") + 1) : text.split("<")[0];
  return dir < 0 ? { from: at - own.length, to: at } : { from: at, to: at + own.length };
}

/**
 * The changes that take a sign out together with the elements of its form,
 * or null where the edit deletes anything else, where the elements around
 * the sign are no form of the edition as a whole, or where nothing would be
 * left in the element around them. Words are not taken this way: what stands
 * around one can be a statement of a person. The space that parts two words
 * stays.
 * @param {TextLike} doc @param {{ from: number, to: number }} edit what the edit would delete @param {number} dir -1 for Backspace, 1 for Delete, 0 for a selection
 * @param {Insertions} slot @param {Context} ctx @returns {Change[] | null}
 */
export function withoutSign(doc, edit, dir, slot, { words, view }) {
  // A key reports hidden markup beside the caret as its range, so the text there decides.
  const text = dir ? textBeside(doc, dir < 0 ? edit.to : edit.from, dir) : edit;
  if (!text) return null;
  let { from, to } = text;
  if (!dir) {
    for (let tag = tagBeside(doc, from, 1); tag && tag.to <= to; tag = tagBeside(doc, from, 1)) from = tag.to;
    for (let tag = tagBeside(doc, to, -1); tag && tag.from >= from; tag = tagBeside(doc, to, -1)) to = tag.from;
    [from, to] = [pastSpace(doc, from, 1), pastSpace(doc, to, -1)];
  }
  const source = doc.sliceString(from, Math.min(to, from + 64));
  const sign = decodeValue(source);
  if (!sign || source.length < to - from || /[<>\s]/.test(source)) return null;
  // A key deletes one character, and a sign of several is one all the same.
  if (dir && [...new Intl.Segmenter().segment(sign)].length > 1 && !entriesOf(slot).some((e) => e.sign === sign)) return null;
  /** @type {{ from: number, to: number } | null} */
  let whole = null;
  for (const { elements } of Object.values(slot.forms ?? {})) {
    if (elements.some((e) => e.element === words?.element)) continue;
    let [a, b] = [from, to];
    const held = [...elements].reverse().every((e) => {
      const [open, close] = [tagBeside(doc, a, -1), tagBeside(doc, b, 1)];
      if (open?.kind !== "start" || close?.kind !== "end" || open.name !== e.element || close.name !== e.element || !carries(doc, open, e)) return false;
      [a, b] = [open.from, close.to];
      return true;
    });
    if (held && (!whole || a < whole.from)) whole = { from: a, to: b };
  }
  if (!whole) return null;
  const [opens, closes] = [edgeOf(doc, whole.from, -1), edgeOf(doc, whole.to, 1)];
  if (opens !== null && closes !== null && !view.blocks.includes(opens || closes)) return null;
  const unit = words ? unitAround(doc, whole.from, words, view) : null;
  const inside = !!unit?.word && unit.startTo <= whole.from && whole.to <= unit.endFrom;
  const right = pastSpace(doc, whole.to, 1);
  let left = pastSpace(doc, whole.from, -1);
  left += Math.max(0, doc.sliceString(left, whole.from).lastIndexOf("\n"));
  // White space on both sides was one before the sign came, and in a word the sign brought what stands on one side.
  const range = left < whole.from && right > whole.to ? { from: left, to: whole.to } : inside ? { from: left, to: right } : whole;
  const change = { ...range, insert: "" };
  return [change, ...(inside && words ? windowedInStep(doc, unit, [change], words, view) : [])];
}

/**
 * Why the schema refuses a form, or "": an element or an attribute it does
 * not know, a fixed value it does not allow, or an element that may not stand
 * in the one around it.
 * @param {Form} form @param {ReturnType<typeof import("./schema.js").schemaReader>} reader
 */
export function formProblem(form, reader) {
  for (const [i, e] of form.elements.entries()) {
    const fixed = Object.entries(e.attributes ?? {});
    const why = reader.problem(e.element, [...fixed.map(([n]) => n), ...(e.ask ?? []).map((a) => a.name)]) || fixed.map(([n, v]) => (v && !v.includes("{") ? reader.field(e.element, n)?.check(v) : "")).find(Boolean) || (e.ask ?? []).flatMap((a) => a.values.map((v) => reader.field(e.element, a.name)?.check(v.value))).find(Boolean);
    if (why) return why;
    const around = form.elements[i - 1]?.element;
    if (around && !reader.childrenOf(around).includes(e.element)) return t("insert.notWithin", { element: e.element, parent: around });
  }
  return "";
}
