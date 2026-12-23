// The annotation actions as data: a registry file (edition/actions.json) names
// per kind of mark the element it writes, fixed attribute values that tell it
// apart from other marks of the same element, the attributes a person sets
// with their editors, the views that offer it and the marker of an outside
// transcription it resolves. The kind of value, one or several values and the
// allowed values of an attribute come from the schema where the entry leaves
// them out (js/schema.js). This module reads, checks, matches and writes the
// registry and holds no edition knowledge; patterns arrive as strings and are
// compiled here.

import { decodeValue, escapeAttribute, forbiddenCharacter } from "./lib/escape.js";
import { attributeChange, readAttribute, readTag, scan } from "./lib/xmlscan.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./schema.js").Kind} Kind
 * @typedef {{ value: string, label?: string, meaning?: string }} ValueChoice
 * @typedef {{
 *   name: string, label?: string, kind?: Kind, registers?: string[], authorities?: Record<string, string>,
 *   values?: (string | ValueChoice)[], open?: boolean, required?: boolean, ask?: boolean, roman?: true | import("./numeral.js").Roman,
 * }} ActionAttribute an attribute rule as the registry writes it; `open` makes
 * `values` suggestions beside which any text the schema allows may be typed; `registers`
 * names registers of the edition a reference points into, `authorities` the
 * authority lookups of the edition with the type each searches for; `roman`
 * proposes the number the marked Roman numeral stands for (js/numeral.js)
 * @typedef {{ kind: string, label: string, marker: string }} Resolves
 * @typedef {{ element: string, label: string, empty?: boolean }} SecondReading
 * @typedef {{
 *   id: string, label: string, key: string, icon?: string | null, element: string,
 *   fixed?: Record<string, string>, attributes?: ActionAttribute[], requireOne?: string[][],
 *   views: ("xml" | "text")[], suggest?: string | null, resolves?: Resolves | null, enabled: boolean,
 *   replaces?: string[], within?: string, wraps?: boolean, where?: "around" | "inside" | "both",
 *   holds?: string, pair?: SecondReading,
 * }} Action `replaces` makes the entry a part that takes the place of a whole
 * element of one of these names, as a paragraph, inside a parent named by
 * `within` (js/parts.js); `within` alone restricts the marks the entry
 * describes to those inside that parent. `wraps: false` makes the entry one
 * that only describes elements the text already holds, as the rows of a
 * table: it wraps nothing and sets their attributes (js/around.js). `where`
 * says for an edition with words as elements whether the element stands
 * around whole words, inside a word or both; without it the entry is offered
 * wherever the schema of passages allows one. `holds` names an element of
 * which the passage holds exactly one and no text beside it, as one sign for
 * each mark. `pair` makes the entry one that
 * writes two readings side by side (js/pairs.js): the text stands in
 * `element`, the second reading a person types in the element of `pair`,
 * named by its label and empty only where `empty` allows it, and both stand
 * in the element `within`. `icon` names a symbol of the sprite
 * in shell.html without its prefix i-: for marks person, place, org, date,
 * del, add, unclear, money (a banknote) and goods (a parcel), or null for none
 * @typedef {{
 *   name: string, label: string, kind: Kind, several: boolean, closed: boolean, open?: boolean,
 *   values: { value: string, label: string, meaning: string }[], description: string,
 *   required: boolean, ask: boolean, registers: string[], authorities: Record<string, string>, roman?: true | import("./numeral.js").Roman,
 * }} Field an attribute rule with what the schema adds, as editors and checks read it
 * @typedef {"given" | "alphabetical"} AttributeOrder the order in which a new element names its attributes
 * @typedef {{ $comment?: string, actions: Action[] }} Registry
 * @typedef {Action & { refused: string, fields: Field[] }} LoadedAction an action with the
 *   reason it is not offered, "" when it is, and its attribute rules completed from the schema
 */

const NAME = /^[A-Za-z_][\w.:-]*$/;
const VIEWS = ["xml", "text"];
const PLACES = ["around", "inside", "both"];
const KINDS = ["text", "list", "reference", "date", "number"];
/** Keys of an entry the core reads; any other is refused, so a misspelt key does not silently switch a rule off. */
const ENTRY_KEYS = new Set(["id", "label", "key", "icon", "element", "fixed", "attributes", "requireOne", "views", "suggest", "resolves", "enabled", "replaces", "within", "wraps", "where", "holds", "pair"]);
const PAIR_KEYS = new Set(["element", "label", "empty"]);
const ATTRIBUTE_KEYS = new Set(["name", "label", "kind", "registers", "authorities", "values", "open", "required", "ask", "roman"]);

const plainValue = (/** @type {unknown} */ v) => typeof v === "string" && !/[<>&"]/.test(v);

/**
 * Why an action cannot be used as written, or "". The registry is edited by
 * hand and in the settings view, so every value that later enters markup or a
 * regular expression is checked here, at the trust boundary.
 * @param {any} a
 */
export function actionProblem(a) {
  if (!a || typeof a !== "object") return t("registry.notObject");
  if (typeof a.id !== "string" || !/^[a-z][\w-]*$/.test(a.id)) return t("registry.id");
  // What loading adds, the reason of a refusal and the completed rules, is no key of the file.
  const unknown = Object.keys(a).find((k) => !ENTRY_KEYS.has(k) && k !== "refused" && k !== "fields");
  if (unknown) return t("registry.unknownKey", { key: unknown, allowed: [...ENTRY_KEYS].join(", ") });
  if (typeof a.label !== "string" || !a.label.trim()) return t("registry.label");
  if (typeof a.key !== "string" || !/^[a-z]$/.test(a.key)) return t("registry.key");
  if (typeof a.element !== "string" || !NAME.test(a.element)) return t("registry.element");
  if (a.fixed !== undefined) {
    if (!a.fixed || typeof a.fixed !== "object" || Array.isArray(a.fixed)) return t("registry.fixed");
    for (const [n, v] of Object.entries(a.fixed)) {
      if (!NAME.test(n)) return t("registry.fixedName", { name: n });
      if (!plainValue(v) || !(/** @type {string} */ (v)).trim()) return t("registry.fixedValue", { name: n });
    }
  }
  if (a.attributes !== undefined && !Array.isArray(a.attributes)) return t("registry.attributes");
  const names = new Set();
  for (const attr of a.attributes ?? []) {
    if (typeof attr?.name !== "string" || !NAME.test(attr.name)) return t("registry.attributeName");
    const extra = Object.keys(attr).find((k) => !ATTRIBUTE_KEYS.has(k));
    if (extra) return t("registry.unknownAttributeKey", { name: attr.name, key: extra, allowed: [...ATTRIBUTE_KEYS].join(", ") });
    if (names.has(attr.name)) return t("registry.attributeTwice", { name: attr.name });
    if (a.fixed && Object.hasOwn(a.fixed, attr.name)) return t("registry.fixedEdited", { name: attr.name });
    names.add(attr.name);
    if (attr.kind !== undefined && !KINDS.includes(attr.kind)) return t("registry.kind", { kind: attr.kind, name: attr.name, allowed: KINDS.join(", ") });
    if (attr.values !== undefined && !(Array.isArray(attr.values) && attr.values.every((v) => plainValue(v) || (v && typeof v === "object" && plainValue(v.value) && (v.label === undefined || typeof v.label === "string") && (v.meaning === undefined || typeof v.meaning === "string"))))) {
      return t("registry.values", { name: attr.name });
    }
    if (attr.registers !== undefined && !(Array.isArray(attr.registers) && attr.registers.every((r) => typeof r === "string" && r))) return t("registry.registers", { name: attr.name });
    if (attr.authorities !== undefined && !(attr.authorities && typeof attr.authorities === "object" && !Array.isArray(attr.authorities) && Object.values(attr.authorities).every((t) => typeof t === "string"))) {
      return t("registry.authorities", { name: attr.name });
    }
    for (const flag of ["required", "ask", "open"]) if (attr[flag] !== undefined && typeof attr[flag] !== "boolean") return t("registry.flag", { flag, name: attr.name });
    if (attr.open && !attr.values?.length) return t("registry.openValues", { name: attr.name });
    if (attr.roman !== undefined && !romanRule(attr.roman)) return t("registry.roman", { name: attr.name });
    if (attr.label !== undefined && typeof attr.label !== "string") return t("registry.attributeLabel", { name: attr.name });
  }
  if (a.requireOne !== undefined) {
    if (!Array.isArray(a.requireOne) || !a.requireOne.every((g) => Array.isArray(g) && g.length > 0 && g.every((n) => names.has(n)))) {
      return t("registry.requireOne");
    }
  }
  if (!Array.isArray(a.views) || !a.views.length || !a.views.every((v) => VIEWS.includes(v))) return t("registry.views");
  if (typeof a.enabled !== "boolean") return t("registry.enabled");
  if (a.within !== undefined && (typeof a.within !== "string" || !NAME.test(a.within))) return t("registry.within");
  if (a.replaces !== undefined) {
    if (!Array.isArray(a.replaces) || !a.replaces.length || !a.replaces.every((n) => typeof n === "string" && NAME.test(n))) return t("registry.replaces");
    if (a.within === undefined) return t("registry.replacesWithin");
    if (a.resolves || a.attributes?.length || a.fixed) return t("registry.replacesPlain");
  }
  if (a.wraps !== undefined && typeof a.wraps !== "boolean") return t("registry.wraps");
  if (a.wraps === false) {
    if (!a.attributes?.length) return t("registry.wrapsAttributes");
    if (a.replaces || a.resolves || a.suggest) return t("registry.wrapsPlain");
  }
  if (a.where !== undefined) {
    if (!PLACES.includes(a.where)) return t("registry.where", { allowed: PLACES.join(", ") });
    if (a.wraps === false || a.replaces) return t("registry.wherePlain");
  }
  if (a.holds !== undefined) {
    if (typeof a.holds !== "string" || !NAME.test(a.holds)) return t("registry.holds");
    if (a.wraps === false || a.replaces || a.pair || a.resolves) return t("registry.holdsPlain");
  }
  if (a.pair !== undefined) {
    const p = a.pair;
    if (!p || typeof p !== "object" || typeof p.element !== "string" || !NAME.test(p.element) || typeof p.label !== "string" || !p.label.trim() || (p.empty !== undefined && typeof p.empty !== "boolean")) return t("registry.pair");
    const extra = Object.keys(p).find((k) => !PAIR_KEYS.has(k));
    if (extra) return t("registry.unknownKey", { key: `${extra} (pair)`, allowed: [...PAIR_KEYS].join(", ") });
    if (a.within === undefined || p.element === a.element) return t("registry.pairWithin");
    if (a.fixed || a.attributes?.length || a.replaces || a.resolves || a.wraps === false) return t("registry.pairPlain");
  }
  if (a.suggest !== null && a.suggest !== undefined && !compiles(a.suggest, "u")) return t("registry.suggest");
  if (a.resolves) {
    const r = a.resolves;
    if (typeof r.kind !== "string" || typeof r.label !== "string" || typeof r.marker !== "string") return t("registry.resolves");
    if (!compiles(r.marker, "")) return t("registry.marker");
    if (!/\((?!\?)/.test(r.marker)) return t("registry.markerGroup");
  }
  return "";
}

/** Whether a value is a rule for reading Roman numerals (js/numeral.js). @param {any} r */
const romanRule = (r) =>
  r === true ||
  (!!r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).every((k) => ["letters", "skip"].includes(k)) &&
    Object.entries(r.letters ?? {}).every(([k, v]) => [...k].length === 1 && typeof v === "string" && /^[IVXLCDM]$/.test(v)) &&
    (r.skip === undefined || (Array.isArray(r.skip) && r.skip.every((/** @type {unknown} */ w) => typeof w === "string" && w))));

/** @param {string} pattern @param {string} flags */
function compiles(pattern, flags) {
  try {
    new RegExp(pattern, flags);
    return true;
  } catch {
    return false;
  }
}

/** Whether two entries for the same element can match the same mark: no fixed attribute of one contradicts the other. @param {Action} a @param {Action} b */
const overlap = (a, b) => (!a.within || !b.within || a.within === b.within) && Object.entries(a.fixed ?? {}).every(([n, v]) => !b.fixed || !Object.hasOwn(b.fixed, n) || b.fixed[n] === v);
/** How precisely an entry describes its marks: its fixed values, and its parent where it names one. @param {Action} a */
const weight = (a) => Object.keys(a.fixed ?? {}).length + (a.within ? 1 : 0);

/**
 * The attribute rules of an entry as editors read them, before the schema is
 * known: what the registry writes, with defaults for what it leaves out.
 * @param {Action} a @returns {Field[]}
 */
function fieldsOf(a) {
  return (a.attributes ?? []).map((x) => ({
    name: x.name,
    label: x.label ?? x.name,
    kind: x.kind ?? (x.registers || x.authorities ? "reference" : x.values ? "list" : "text"),
    several: false,
    closed: !!x.values && !x.open,
    ...(x.open ? { open: true } : {}),
    values: (x.values ?? []).map((v) => (typeof v === "string" ? { value: v, label: v, meaning: "" } : { value: v.value, label: v.label ?? v.value, meaning: v.meaning ?? "" })),
    description: "",
    required: !!x.required,
    ask: !!x.ask,
    ...(x.roman ? { roman: x.roman } : {}),
    registers: x.registers ?? [],
    authorities: x.authorities ?? {},
  }));
}

/**
 * Reads a registry. Malformed entries stay in the list with their reason,
 * so the settings view can show what was refused; duplicate ids or keys, and
 * a second entry of the same weight that could claim the same marks as an
 * earlier one, refuse the later entry.
 * @param {any} json
 * @returns {LoadedAction[]}
 */
export function loadActions(json) {
  const list = Array.isArray(json?.actions) ? json.actions : [];
  const ids = new Set();
  const keys = new Set();
  /** @type {Action[]} */
  const accepted = [];
  return list.map((/** @type {any} */ a) => {
    let refused = actionProblem(a);
    if (!refused && ids.has(a.id)) refused = t("registry.idTwice", { id: a.id });
    if (!refused && keys.has(a.key)) refused = t("registry.keyTaken", { key: a.key });
    const rival = refused ? null : accepted.find((b) => b.element === a.element && weight(b) === weight(a) && overlap(a, b) && overlap(b, a));
    if (rival) refused = t("registry.rival", { id: rival.id, element: a.element });
    if (!refused) {
      ids.add(a.id);
      keys.add(a.key);
      accepted.push(a);
    }
    return { ...a, refused, fields: refused ? [] : fieldsOf(a) };
  });
}

/** Kinds an entry may give an attribute whose schema kind is the key: a kind that would write values the schema refuses is not among them. */
const COMPATIBLE = {
  text: ["text", "list", "reference"],
  list: ["list", "text"],
  reference: ["reference", "text"],
  date: ["date"],
  number: ["number"],
};

/**
 * Completes the attribute rules from the schema and refuses actions whose
 * element, attributes, fixed values or kinds the schema does not allow. With
 * only a function of element and attribute names, as earlier callers pass,
 * the names are checked and nothing is completed.
 * @param {LoadedAction[]} actions
 * @param {ReturnType<typeof import("./schema.js").schemaReader> | ((element: string, attributes: string[]) => string)} schema
 */
export function checkAgainstSchema(actions, schema) {
  const reader = typeof schema === "function" ? null : schema;
  const problem = typeof schema === "function" ? schema : schema.problem;
  for (const a of actions) {
    if (a.refused) continue;
    a.refused = problem(a.element, [...Object.keys(a.fixed ?? {}), ...(a.attributes ?? []).map((x) => x.name)]);
    if (a.pair && !a.refused) a.refused = problem(a.pair.element, []) || problem(/** @type {string} */ (a.within), []);
    if (a.refused || !reader) continue;
    const apart = a.pair && [a.element, a.pair.element].find((name) => !reader.childrenOf(/** @type {string} */ (a.within)).includes(name));
    if (apart) a.refused = t("registry.pairSchema", { element: apart, within: a.within });
    for (const [n, v] of Object.entries(a.fixed ?? {})) {
      const reason = reader.field(a.element, n)?.check(v);
      if (reason) a.refused = t("registry.fixedRefused", { reason });
    }
    for (const f of a.fields) {
      const s = /** @type {import("./schema.js").Field} */ (reader.field(a.element, f.name));
      const rule = /** @type {ActionAttribute} */ ((a.attributes ?? []).find((x) => x.name === f.name));
      if (rule.kind && !COMPATIBLE[s.kind].includes(rule.kind)) {
        a.refused ||= t("registry.kindConflict", { name: f.name, schema: kindName(s.kind), action: kindName(rule.kind) });
        continue;
      }
      f.kind = rule.kind ?? (rule.registers || rule.authorities ? "reference" : rule.values ? "list" : s.kind);
      f.several = s.several;
      f.description = s.description;
      if (!rule.values) {
        f.values = s.values.map((v) => ({ value: v.value, label: v.value, meaning: v.meaning }));
        f.closed = s.closed;
      } else {
        // A list the schema closes stays closed, since it would refuse any other text.
        if (rule.open) f.closed = s.closed;
        const meaning = new Map(s.values.map((v) => [v.value, v.meaning]));
        for (const v of f.values) v.meaning ||= meaning.get(v.value) ?? "";
        const refused = f.values.map((v) => s.check(v.value)).find(Boolean);
        if (refused) a.refused ||= t("registry.valuesRefused", { reason: refused });
      }
    }
  }
  return actions;
}

/** A kind of value in the words of the interface. @param {string} kind */
export const kindName = (kind) => t(`kind.${kind}`);

/**
 * The entry a mark belongs to: of the loaded entries for its element whose
 * fixed values it carries and whose parent, where it names one, is the
 * parent of the mark, the most precise one. Entries that were refused do not
 * count. Without a parent, as where a caller does not know it, the parent of
 * an entry is not asked.
 * @template {Action & { refused?: string }} A
 * @param {A[]} actions @param {string} element @param {Record<string, string>} attrs the values of the mark
 * @param {string} [parent] the element the mark stands in
 * @returns {A | undefined}
 */
export function entryFor(actions, element, attrs, parent = undefined) {
  let best;
  for (const a of actions) {
    if (a.refused || a.element !== element) continue;
    if (a.within && parent !== undefined && a.within !== parent) continue;
    if (!Object.entries(a.fixed ?? {}).every(([n, v]) => attrs[n] === v)) continue;
    if (!best || weight(a) > weight(best)) best = a;
  }
  return best;
}

/**
 * The attribute values of a start tag as read, decoded; {} when the tag cannot be read.
 * @param {string} tag the text of a start or empty tag
 * @returns {Record<string, string>}
 */
export function attributesOf(tag) {
  const { tag: read } = readTag(tag, 0);
  if (!read) return {};
  return Object.fromEntries(read.attributes.map((a) => [a.name, decodeValue(tag.slice(a.valueFrom, a.valueTo))]));
}

/**
 * What a mark of this entry still lacks: the required attributes without a
 * value and the groups of which none is set, each as the list of its names.
 * A value of only white space counts as none.
 * @param {Action} a @param {Record<string, string>} attrs
 * @returns {string[][]}
 */
export function missing(a, attrs) {
  const set = (/** @type {string} */ n) => !!attrs[n]?.trim();
  return [...(a.attributes ?? []).filter((x) => x.required && !set(x.name)).map((x) => [x.name]), ...(a.requireOne ?? []).filter((g) => !g.some(set))];
}

/** Whether choosing the action opens the dialog: it writes a second reading, or one of its attributes asks for a value. @param {Action} a */
export const asks = (a) => !!a.pair || (a.attributes ?? []).some((x) => x.ask);

/** The entries that write one new element around a text. @template {Action} A @param {A[]} actions @returns {A[]} */
export const wrapping = (actions) => actions.filter((a) => a.wraps !== false && !a.pair);

/**
 * Whether an action stands at a passage: `inside` for one that lies between
 * the tags of a word, `letters` for one the person selected letter by letter,
 * which only an action takes that says it stands inside a word.
 * @param {Action} a @param {boolean} inside @param {boolean} [letters]
 */
export const standsHere = (a, inside, letters = false) => (a.where === undefined ? !letters : a.where === "both" || (a.where === "inside") === inside);

/**
 * Whether a passage holds exactly one element of a name and no text beside
 * it: other tags may stand around it, and white space.
 * @param {string} text @param {string} name
 */
export function holdsOne(text, name) {
  const s = scan(text);
  if (s.error) return false;
  let depth = 0;
  let found = 0;
  let at = 0;
  let beside = "";
  for (const tok of s.tokens) {
    if (!depth) beside += tok.kind === "cdata" ? text.slice(at, tok.to) : text.slice(at, tok.from);
    at = tok.to;
    if (tok.name !== name) continue;
    if (tok.kind === "empty" && !depth) found++;
    else if (tok.kind === "start" && depth++ === 0) found++;
    // An end tag without its start tag means that the passage begins inside the element.
    else if (tok.kind === "end" && --depth < 0) return false;
  }
  return found === 1 && !depth && !(beside + text.slice(at)).trim();
}

/** Actions the menu offers in a view: switched on, not refused. @param {LoadedAction[]} actions @param {"xml" | "text"} view */
export const offered = (actions, view) => actions.filter((a) => a.enabled && !a.refused && a.views.includes(view));

/**
 * The open-work detectors of the markers the actions resolve. Every marker
 * counts, whether its action is switched on or not, because the marker stays
 * open work in the text; `action` names the action only while it is usable.
 * @param {LoadedAction[]} actions
 * @returns {import("./state.js").Detector[]}
 */
export function markerDetectors(actions) {
  return actions
    .filter((a) => a.resolves && !actionProblem(a))
    .map((a) => {
      const pattern = new RegExp(/** @type {Resolves} */ (a.resolves).marker, "g");
      return {
        key: /** @type {Resolves} */ (a.resolves).kind,
        label: /** @type {Resolves} */ (a.resolves).label,
        find: (/** @type {string} */ text) => [...text.matchAll(pattern)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length })),
        action: a.enabled && !a.refused ? a.id : undefined,
      };
    });
}

/**
 * The selection without the marker syntax of the action, when the selection
 * is exactly one marker; otherwise unchanged.
 * @param {Action} a @param {string} text
 */
export function stripMarker(a, text) {
  return text.slice(...keptRange(a, text));
}

/**
 * The part of a selection that stays when the action wraps it, as offsets
 * into the selection: the content of the marker when the selection is
 * exactly one marker of the action, else all of it.
 * @param {Action} a @param {string} text
 * @returns {[number, number]}
 */
export function keptRange(a, text) {
  if (!a.resolves) return [0, text.length];
  const kept = new RegExp(`^(?:${a.resolves.marker})$`, "d").exec(text)?.indices?.[1];
  return kept ? [kept[0], kept[1]] : [0, text.length];
}

/** Whether the selection suggests this action: it is one of its markers, or matches its suggest pattern. @param {Action} a @param {string} text */
export function suggests(a, text) {
  if (a.resolves) return stripMarker(a, text) !== text;
  return !!a.suggest && new RegExp(a.suggest, "u").test(text.trim());
}

/** Why an attribute value cannot be written, in the language of the interface, or "". @param {string} name @param {string} value */
function valueProblem(name, value) {
  const bad = forbiddenCharacter(value);
  return bad ? t("registry.badCharacter", { name, character: bad }) : "";
}

/**
 * The start and end tag of an action, with the given attributes in order, or
 * all of them ordered by name where the edition asks for it (writtenForm).
 * Throws with the reason when a value holds a character XML forbids, since no
 * reference can stand for it either.
 * @param {Action} a @param {Record<string, string>} [attrs] @param {AttributeOrder} [order]
 * @returns {{ open: string, close: string }}
 */
export function tags(a, attrs = {}, order = "given") {
  // The fixed values come first: they say what kind of mark this is.
  const list = [...Object.entries(a.fixed ?? {}), ...Object.entries(attrs).filter(([n]) => !a.fixed || !Object.hasOwn(a.fixed, n))].filter(([, v]) => v !== "");
  if (order === "alphabetical") list.sort(([m], [n]) => (m < n ? -1 : 1));
  for (const [k, v] of list) {
    const problem = valueProblem(k, v);
    if (problem) throw new Error(problem);
  }
  return { open: `<${a.element}${list.map(([k, v]) => ` ${k}="${escapeAttribute(v)}"`).join("")}>`, close: `</${a.element}>` };
}

/**
 * The element of an action around a text, as a preview shows it.
 * @param {Action} a @param {string} text already XML text @param {Record<string, string>} [attrs]
 */
export function wrap(a, text, attrs = {}) {
  const { open, close } = tags(a, attrs);
  return open + text + close;
}

/**
 * The changes that write tags around the selection [from, to): an insertion
 * before and one after the part that stays, which also replaces the marker
 * syntax around it. Every character of that part keeps its place and its
 * bytes, line endings included, because nothing reinserts it. Around whole
 * lines of words (`lines`) each tag takes a line of its own with their
 * indentation; the lines between them are not indented further, since only
 * the tags are the edit.
 * @param {number} from @param {number} to @param {{ open: string, close: string }} t from tags()
 * @param {[number, number]} [kept] from keptRange(), the whole selection by default
 * @param {{ from: number, to: number, indent: string } | null} [lines] from wordLines() of js/words.js
 */
export function wrapChanges(from, to, { open, close }, kept = [0, to - from], lines = null) {
  if (lines && kept[0] === 0 && kept[1] === to - from) {
    return [
      { from: lines.from, to: lines.from, insert: `${open}\n${lines.indent}` },
      { from: lines.to, to: lines.to, insert: `\n${lines.indent}${close}` },
    ];
  }
  return [
    { from, to: from + kept[0], insert: open },
    { from: from + kept[1], to, insert: close },
  ];
}

/**
 * The changes that remove the two tags of an element, with the lines
 * wrapChanges gave them: a line break and the indentation of the start tag
 * after it, and the same before the end tag, which ends its line. Anything
 * else stays, so no white space between two words goes with the tags.
 * @param {import("./words.js").TextLike} doc with line breaks as \n
 * @param {{ from: number, to: number, insert: string }[]} removal the end tag and the start tag
 */
export function unwrapChanges(doc, removal) {
  const [close, open] = removal;
  let line = open.from;
  while (line > 0 && /[ \t]/.test(doc.sliceString(line - 1, line))) line--;
  if (line > 0 && doc.sliceString(line - 1, line) !== "\n") return removal;
  let rest = close.to;
  while (rest < doc.length && /[ \t]/.test(doc.sliceString(rest, rest + 1))) rest++;
  if (rest < doc.length && doc.sliceString(rest, rest + 1) !== "\n") return removal;
  const edge = `\n${doc.sliceString(line, open.from)}`;
  const [a, b] = [open.to + edge.length, close.from - edge.length];
  if (a >= b || doc.sliceString(open.to, a) !== edge || doc.sliceString(b, close.from) !== edge || !/\S/.test(doc.sliceString(a, a + 1))) return removal;
  return [{ ...close, from: b }, { ...open, to: a }];
}

/**
 * The change that sets one attribute of the tag at `at` (attributeChange),
 * where a new one stands before the first whose name follows it in the
 * alphabet if the edition orders attributes by name.
 * @param {string} text @param {number} at @param {string} name
 * @param {((quote: '"' | "'") => string) | null} encode @param {AttributeOrder} [order]
 */
export function orderedChange(text, at, name, encode, order = "given") {
  const { change, reason } = attributeChange(text, at, name, encode);
  if (!change || order !== "alphabetical" || encode === null) return { change, reason };
  const { tag } = readTag(text, at);
  const next = tag?.attributes.findIndex((a) => a.name > name) ?? -1;
  if (!tag || next < 0 || tag.attributes.some((a) => a.name === name)) return { change, reason };
  const from = next ? tag.attributes[next - 1].valueTo + 1 : tag.from + 1 + tag.name.length;
  return { change: { ...change, from, to: from }, reason };
}

/**
 * An opening tag with attributes set, replaced or removed (null), keeping the
 * others, their quoting and the layout of the tag. An attribute whose value as
 * read already equals the new one keeps its bytes. No tag and a German reason
 * when the tag cannot be read or a value cannot be written, so nothing is
 * written into a place nobody chose.
 * @param {string} tag e.g. <persName ref="x" type='y'>
 * @param {Record<string, string | null>} changes @param {AttributeOrder} [order] where a new attribute goes
 * @returns {{ tag: string | null, reason: string }}
 */
export function withAttributes(tag, changes, order = "given") {
  let out = tag;
  for (const [name, value] of Object.entries(changes)) {
    const problem = value === null ? "" : valueProblem(name, value);
    if (problem) return { tag: null, reason: problem };
    const { attribute, reason } = readAttribute(out, 0, name);
    if (reason) return { tag: null, reason: t("registry.tagUnreadable") };
    if (attribute && value !== null && decodeValue(out.slice(attribute.valueFrom, attribute.valueTo)) === value) continue;
    const { change } = orderedChange(out, 0, name, value === null ? null : (quote) => escapeAttribute(value, quote), order);
    if (change) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  }
  return { tag: out, reason: "" };
}

/**
 * Element suggestions for the code editor from the actions, merged with the
 * structural elements the edition names.
 * @param {LoadedAction[]} actions @param {any[]} structural
 */
export function elementSuggestions(actions, structural) {
  /** @type {Map<string, Map<string, string[] | null>>} */
  const byElement = new Map();
  for (const a of actions) {
    if (a.refused) continue;
    const attrs = byElement.get(a.element) ?? new Map();
    byElement.set(a.element, attrs);
    for (const [n, v] of Object.entries(a.fixed ?? {})) attrs.set(n, [...new Set([...(attrs.get(n) ?? []), v])]);
    for (const name of a.pair ? [a.pair.element, /** @type {string} */ (a.within)] : []) if (!byElement.has(name)) byElement.set(name, new Map());
    for (const f of a.fields) attrs.set(f.name, f.values.length ? [...new Set([...(attrs.get(f.name) ?? []), ...f.values.map((v) => v.value)])] : (attrs.get(f.name) ?? null));
  }
  const fromActions = [...byElement].map(([name, attrs]) => ({ name, attributes: [...attrs].map(([n, values]) => (values ? { name: n, values } : n)) }));
  return [...fromActions, ...structural.filter((e) => !byElement.has(e.name))];
}

/**
 * The registry as written to disk: two-space JSON with a final line break,
 * in the line ending the file had, without the load-time fields. Loading and
 * writing an unchanged registry yields the same bytes.
 * @param {string | undefined} comment @param {LoadedAction[]} actions @param {string} lineBreak
 */
export function serializeRegistry(comment, actions, lineBreak = "\n") {
  const plain = actions.map(({ refused, fields, ...a }) => a);
  const json = JSON.stringify(comment === undefined ? { actions: plain } : { $comment: comment, actions: plain }, null, 2);
  return `${json}\n`.replace(/\n/g, lineBreak);
}

/**
 * An entry for an element the registry does not describe, chosen from the
 * schema: it writes the element alone and edits the named attributes with
 * the rules the schema gives them. It is never part of the registry.
 * @param {ReturnType<typeof import("./schema.js").schemaReader>} reader
 * @param {string} element @param {string[]} [names] the attributes it edits
 * @returns {LoadedAction & { other: true }}
 */
export function otherEntry(reader, element, names = []) {
  const fields = names.map((name) => {
    const s = reader.field(element, name);
    return {
      name,
      label: name,
      kind: s?.kind ?? "text",
      several: s?.several ?? false,
      closed: s?.closed ?? false,
      values: (s?.values ?? []).map((v) => ({ value: v.value, label: v.value, meaning: v.meaning })),
      description: s?.description ?? "",
      required: false,
      ask: false,
      registers: [],
      authorities: {},
    };
  });
  return { id: "", label: `<${element}>`, key: "", element, attributes: names.map((name) => ({ name })), views: ["xml", "text"], enabled: true, refused: "", fields, other: true };
}
