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
import { attributeChange, readAttribute, readTag } from "./lib/xmlscan.js";

/**
 * @typedef {import("./schema.js").Kind} Kind
 * @typedef {{ value: string, label?: string, meaning?: string }} ValueChoice
 * @typedef {{
 *   name: string, label?: string, kind?: Kind, registers?: string[], authorities?: Record<string, string>,
 *   values?: (string | ValueChoice)[], required?: boolean, ask?: boolean,
 * }} ActionAttribute an attribute rule as the registry writes it; `registers`
 * names registers of the edition a reference points into, `authorities` the
 * authority lookups of the edition with the type each searches for
 * @typedef {{ kind: string, label: string, marker: string }} Resolves
 * @typedef {{
 *   id: string, label: string, key: string, icon?: string | null, element: string,
 *   fixed?: Record<string, string>, attributes?: ActionAttribute[], requireOne?: string[][],
 *   views: ("xml" | "text")[], suggest?: string | null, resolves?: Resolves | null, enabled: boolean,
 *   replaces?: string[], within?: string,
 * }} Action `replaces` makes the entry a part that takes the place of a whole
 * element of one of these names, as a paragraph, inside a parent named by
 * `within` (js/parts.js); `within` alone restricts the marks the entry
 * describes to those inside that parent. `icon` names a symbol of the sprite
 * in shell.html without its prefix i-: for marks person, place, org, date,
 * del, add, unclear, money (a banknote) and goods (a parcel), or null for none
 * @typedef {{
 *   name: string, label: string, kind: Kind, several: boolean, closed: boolean,
 *   values: { value: string, label: string, meaning: string }[], description: string,
 *   required: boolean, ask: boolean, registers: string[], authorities: Record<string, string>,
 * }} Field an attribute rule with what the schema adds, as editors and checks read it
 * @typedef {{ $comment?: string, actions: Action[] }} Registry
 * @typedef {Action & { refused: string, fields: Field[] }} LoadedAction an action with the
 *   reason it is not offered, "" when it is, and its attribute rules completed from the schema
 */

const NAME = /^[A-Za-z_][\w.:-]*$/;
const VIEWS = ["xml", "text"];
const KINDS = ["text", "list", "reference", "date", "number"];
/** Keys of an entry the core reads; any other is refused, so a misspelt key does not silently switch a rule off. */
const ENTRY_KEYS = new Set(["id", "label", "key", "icon", "element", "fixed", "attributes", "requireOne", "views", "suggest", "resolves", "enabled", "replaces", "within"]);
const ATTRIBUTE_KEYS = new Set(["name", "label", "kind", "registers", "authorities", "values", "required", "ask"]);

const plainValue = (/** @type {unknown} */ v) => typeof v === "string" && !/[<>&"]/.test(v);

/**
 * Why an action cannot be used as written, or "". The registry is edited by
 * hand and in the settings view, so every value that later enters markup or a
 * regular expression is checked here, at the trust boundary.
 * @param {any} a
 */
export function actionProblem(a) {
  if (!a || typeof a !== "object") return "Der Eintrag ist kein Objekt.";
  if (typeof a.id !== "string" || !/^[a-z][\w-]*$/.test(a.id)) return "Die Kennung (id) fehlt oder enthält unzulässige Zeichen.";
  // What loading adds, the reason of a refusal and the completed rules, is no key of the file.
  const unknown = Object.keys(a).find((k) => !ENTRY_KEYS.has(k) && k !== "refused" && k !== "fields");
  if (unknown) return `Der Schlüssel „${unknown}“ ist unbekannt, erlaubt sind ${[...ENTRY_KEYS].join(", ")}.`;
  if (typeof a.label !== "string" || !a.label.trim()) return "Die Bezeichnung (label) fehlt.";
  if (typeof a.key !== "string" || !/^[a-z]$/.test(a.key)) return "Die Taste (key) muss ein einzelner Kleinbuchstabe sein.";
  if (typeof a.element !== "string" || !NAME.test(a.element)) return "Der Elementname fehlt oder ist kein XML-Name.";
  if (a.fixed !== undefined) {
    if (!a.fixed || typeof a.fixed !== "object" || Array.isArray(a.fixed)) return "Die festen Werte (fixed) sind kein Objekt.";
    for (const [n, v] of Object.entries(a.fixed)) {
      if (!NAME.test(n)) return `Der feste Wert ${n} hat keinen XML-Namen.`;
      if (!plainValue(v) || !(/** @type {string} */ (v)).trim()) return `Der feste Wert von @${n} ist keine einfache Zeichenkette.`;
    }
  }
  if (a.attributes !== undefined && !Array.isArray(a.attributes)) return "Die Attributliste (attributes) ist keine Liste.";
  const names = new Set();
  for (const attr of a.attributes ?? []) {
    if (typeof attr?.name !== "string" || !NAME.test(attr.name)) return "Ein Attributname ist kein XML-Name.";
    const extra = Object.keys(attr).find((k) => !ATTRIBUTE_KEYS.has(k));
    if (extra) return `@${attr.name}: der Schlüssel „${extra}“ ist unbekannt, erlaubt sind ${[...ATTRIBUTE_KEYS].join(", ")}.`;
    if (names.has(attr.name)) return `@${attr.name} steht zweimal in der Attributliste.`;
    if (a.fixed && Object.hasOwn(a.fixed, attr.name)) return `@${attr.name} ist fest gesetzt und kann nicht zugleich bearbeitet werden.`;
    names.add(attr.name);
    if (attr.kind !== undefined && !KINDS.includes(attr.kind)) return `Die Art „${attr.kind}“ von @${attr.name} ist unbekannt, erlaubt sind ${KINDS.join(", ")}.`;
    if (attr.values !== undefined && !(Array.isArray(attr.values) && attr.values.every((v) => plainValue(v) || (v && typeof v === "object" && plainValue(v.value) && (v.label === undefined || typeof v.label === "string") && (v.meaning === undefined || typeof v.meaning === "string"))))) {
      return `Die Werte von @${attr.name} sind keine Liste einfacher Zeichenketten oder Objekte mit value, label und meaning.`;
    }
    if (attr.registers !== undefined && !(Array.isArray(attr.registers) && attr.registers.every((r) => typeof r === "string" && r))) return `Die Register von @${attr.name} sind keine Liste von Namen.`;
    if (attr.authorities !== undefined && !(attr.authorities && typeof attr.authorities === "object" && !Array.isArray(attr.authorities) && Object.values(attr.authorities).every((t) => typeof t === "string"))) {
      return `Die Normdaten von @${attr.name} sind kein Objekt aus Name und Typ.`;
    }
    for (const flag of ["required", "ask"]) if (attr[flag] !== undefined && typeof attr[flag] !== "boolean") return `${flag} von @${attr.name} muss true oder false sein.`;
    if (attr.label !== undefined && typeof attr.label !== "string") return `Die Bezeichnung von @${attr.name} ist keine Zeichenkette.`;
  }
  if (a.requireOne !== undefined) {
    if (!Array.isArray(a.requireOne) || !a.requireOne.every((g) => Array.isArray(g) && g.length > 0 && g.every((n) => names.has(n)))) {
      return "requireOne braucht Gruppen von Attributen, die in der Attributliste stehen.";
    }
  }
  if (!Array.isArray(a.views) || !a.views.length || !a.views.every((v) => VIEWS.includes(v))) return "Die Ansichten (views) müssen xml, text oder beide sein.";
  if (typeof a.enabled !== "boolean") return "Der Schalter (enabled) muss true oder false sein.";
  if (a.within !== undefined && (typeof a.within !== "string" || !NAME.test(a.within))) return "Das Elternelement (within) ist kein XML-Name.";
  if (a.replaces !== undefined) {
    if (!Array.isArray(a.replaces) || !a.replaces.length || !a.replaces.every((n) => typeof n === "string" && NAME.test(n))) return "replaces braucht eine Liste von Elementnamen.";
    if (a.within === undefined) return "Ein Teil, der ein Element ersetzt (replaces), braucht sein Elternelement (within).";
    if (a.resolves || a.attributes?.length || a.fixed) return "Ein Teil (replaces) schreibt nur seine Tags, ohne Attribute und ohne Marker.";
  }
  if (a.suggest !== null && a.suggest !== undefined && !compiles(a.suggest, "u")) return "Das Vorschlagsmuster (suggest) ist kein gültiger regulärer Ausdruck.";
  if (a.resolves) {
    const r = a.resolves;
    if (typeof r.kind !== "string" || typeof r.label !== "string" || typeof r.marker !== "string") return "resolves braucht kind, label und marker.";
    if (!compiles(r.marker, "")) return "Das Markermuster (marker) ist kein gültiger regulärer Ausdruck.";
    if (!/\((?!\?)/.test(r.marker)) return "Das Markermuster braucht eine Gruppe für den Inhalt, der beim Auszeichnen bleibt.";
  }
  return "";
}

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
    closed: !!x.values,
    values: (x.values ?? []).map((v) => (typeof v === "string" ? { value: v, label: v, meaning: "" } : { value: v.value, label: v.label ?? v.value, meaning: v.meaning ?? "" })),
    description: "",
    required: !!x.required,
    ask: !!x.ask,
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
    if (!refused && ids.has(a.id)) refused = `Die Kennung ${a.id} ist doppelt.`;
    if (!refused && keys.has(a.key)) refused = `Die Taste ${a.key} ist schon vergeben.`;
    const rival = refused ? null : accepted.find((b) => b.element === a.element && weight(b) === weight(a) && overlap(a, b) && overlap(b, a));
    if (rival) refused = `Der Eintrag ${rival.id} beschreibt dieselben Auszeichnungen <${a.element}> gleich genau; feste Werte (fixed) müssen sie unterscheiden.`;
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
    if (a.refused || !reader) continue;
    for (const [n, v] of Object.entries(a.fixed ?? {})) {
      const reason = reader.field(a.element, n)?.check(v);
      if (reason) a.refused = `Fester Wert: ${reason}`;
    }
    for (const f of a.fields) {
      const s = /** @type {import("./schema.js").Field} */ (reader.field(a.element, f.name));
      const rule = /** @type {ActionAttribute} */ ((a.attributes ?? []).find((x) => x.name === f.name));
      if (rule.kind && !COMPATIBLE[s.kind].includes(rule.kind)) {
        a.refused ||= `@${f.name} ist im Schema ${KIND_NAMES[s.kind]}, die Aktion behandelt es als ${KIND_NAMES[rule.kind]}.`;
        continue;
      }
      f.kind = rule.kind ?? (rule.registers || rule.authorities ? "reference" : rule.values ? "list" : s.kind);
      f.several = s.several;
      f.description = s.description;
      if (!rule.values) {
        f.values = s.values.map((v) => ({ value: v.value, label: v.value, meaning: v.meaning }));
        f.closed = s.closed;
      } else {
        const meaning = new Map(s.values.map((v) => [v.value, v.meaning]));
        for (const v of f.values) v.meaning ||= meaning.get(v.value) ?? "";
        const refused = f.values.map((v) => s.check(v.value)).find(Boolean);
        if (refused) a.refused ||= `Werte der Aktion: ${refused}`;
      }
    }
  }
  return actions;
}

/** The kinds in the words of the interface. */
export const KIND_NAMES = { text: "Text", list: "eine Werteliste", reference: "ein Verweis", date: "ein Datum", number: "eine Zahl" };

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

/** Whether choosing the action opens the dialog: one of its attributes asks for a value. @param {Action} a */
export const asks = (a) => (a.attributes ?? []).some((x) => x.ask);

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

/** Why an attribute value cannot be written, in German, or "". @param {string} name @param {string} value */
function valueProblem(name, value) {
  const bad = forbiddenCharacter(value);
  return bad ? `@${name} enthält das in XML unzulässige Zeichen ${bad}` : "";
}

/**
 * The start and end tag of an action, with the given attributes in order.
 * Throws with the reason when a value holds a character XML forbids, since no
 * reference can stand for it either.
 * @param {Action} a @param {Record<string, string>} [attrs]
 * @returns {{ open: string, close: string }}
 */
export function tags(a, attrs = {}) {
  // The fixed values come first: they say what kind of mark this is.
  const list = [...Object.entries(a.fixed ?? {}), ...Object.entries(attrs).filter(([n]) => !a.fixed || !Object.hasOwn(a.fixed, n))].filter(([, v]) => v !== "");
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
 * bytes, line endings included, because nothing reinserts it.
 * @param {number} from @param {number} to @param {{ open: string, close: string }} t from tags()
 * @param {[number, number]} [kept] from keptRange(), the whole selection by default
 */
export function wrapChanges(from, to, { open, close }, kept = [0, to - from]) {
  return [
    { from, to: from + kept[0], insert: open },
    { from: from + kept[1], to, insert: close },
  ];
}

/**
 * An opening tag with attributes set, replaced or removed (null), keeping the
 * others, their quoting and the layout of the tag. An attribute whose value as
 * read already equals the new one keeps its bytes. No tag and a German reason
 * when the tag cannot be read or a value cannot be written, so nothing is
 * written into a place nobody chose.
 * @param {string} tag e.g. <persName ref="x" type='y'>
 * @param {Record<string, string | null>} changes
 * @returns {{ tag: string | null, reason: string }}
 */
export function withAttributes(tag, changes) {
  let out = tag;
  for (const [name, value] of Object.entries(changes)) {
    const problem = value === null ? "" : valueProblem(name, value);
    if (problem) return { tag: null, reason: problem };
    const { attribute, reason } = readAttribute(out, 0, name);
    if (reason) return { tag: null, reason: "Der Tag der Auszeichnung lässt sich nicht lesen" };
    if (attribute && value !== null && decodeValue(out.slice(attribute.valueFrom, attribute.valueTo)) === value) continue;
    const { change } = attributeChange(out, 0, name, value === null ? null : (quote) => escapeAttribute(value, quote));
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
    for (const f of a.fields) attrs.set(f.name, f.values.length ? [...new Set([...(attrs.get(f.name) ?? []), ...f.values.map((v) => v.value)])] : (attrs.get(f.name) ?? null));
  }
  const fromActions = [...byElement].map(([name, attrs]) => ({ name, attributes: [...attrs].map(([n, values]) => (values ? { name: n, values } : n)) }));
  return [...fromActions, ...structural.filter((e) => !byElement.has(e.name))];
}

/**
 * Element suggestions from a project schema: every element it defines with
 * every attribute it allows, and the values of a closed or suggested list.
 * @param {ReturnType<typeof import("./schema.js").schemaReader>} reader
 */
export function schemaSuggestions(reader) {
  return reader.elementNames().map((name) => ({
    name,
    attributes: (reader.attributeNames(name) ?? []).map((n) => {
      const values = reader.field(name, n)?.values.map((v) => v.value) ?? [];
      return values.length ? { name: n, values } : n;
    }),
  }));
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
