// What a RELAX NG schema in XML syntax allows, read from its text: which
// elements exist, which attributes each carries, including those it takes
// from attribute classes, and for an attribute the kind of value it takes,
// one value or several, its allowed or suggested values and the English
// description the schema carries. The registry of an edition names only the
// attributes it uses; what it leaves out comes from here. Validation proper
// stays with js/validate.js. Works on text, so Node can run it as well.

/**
 * @typedef {"text" | "list" | "reference" | "date" | "number"} Kind
 * @typedef {{ value: string, meaning: string }} Value
 * @typedef {{
 *   name: string, kind: Kind, several: boolean, closed: boolean, values: Value[],
 *   description: string, check: (value: string) => string,
 * }} Field what the schema says about one attribute of an element; `closed`
 * when only the listed values are allowed; `check` gives the reason a value
 * is not allowed, in German, or ""
 */

/** A documentation annotation, which may be written empty and self-closed. */
const DOC = /<a:documentation[^>]*?(?:\/>|>([\s\S]*?)<\/a:documentation>)/;
const DOCS = new RegExp(DOC.source, "g");
const unescape = (/** @type {string} */ s) => s.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const DATE_TYPES = {
  date: /^-?\d{4,}-\d{2}-\d{2}(Z|[+-]\d{2}:\d{2})?$/,
  gYear: /^-?\d{4,}(Z|[+-]\d{2}:\d{2})?$/,
  gYearMonth: /^-?\d{4,}-\d{2}(Z|[+-]\d{2}:\d{2})?$/,
  gMonth: /^--\d{2}(Z|[+-]\d{2}:\d{2})?$/,
  gMonthDay: /^--\d{2}-\d{2}(Z|[+-]\d{2}:\d{2})?$/,
  gDay: /^---\d{2}(Z|[+-]\d{2}:\d{2})?$/,
  time: /^\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/,
  dateTime: /^-?\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/,
};
const NUMBER_TYPES = {
  decimal: /^[+-]?(\d+(\.\d*)?|\.\d+)$/,
  double: /^([+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|INF|-INF|NaN)$/,
  float: /^([+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|INF|-INF|NaN)$/,
  integer: /^[+-]?\d+$/,
  nonNegativeInteger: /^\+?\d+$/,
  positiveInteger: /^\+?0*[1-9]\d*$/,
  nonPositiveInteger: /^(-\d+|[+-]?0+)$/,
  negativeInteger: /^-0*[1-9]\d*$/,
};
/** Values that read as numbers and as words, to tell a pattern of numbers from one of words. */
const NUMERALS = ["1", "12", "0.5", "-3", "1/2"];
const WORDS = ["a", "x1", "1a", "eins"];

/**
 * An XSD pattern as a whole-value test; null when JavaScript cannot read it.
 * XSD patterns are anchored and close to JavaScript's syntax; the escapes of
 * XML names (\i, \c) are not, and such a pattern reads as none.
 * @param {string} pattern
 */
function patternTest(pattern) {
  for (const flags of ["u", ""]) {
    try {
      const re = new RegExp(`^(?:${pattern})$`, flags);
      return (/** @type {string} */ v) => re.test(v);
    } catch {
      // The next flags, then none.
    }
  }
  return null;
}

/**
 * The alternatives of a datatype: each <data> of the body as a test of one
 * value, with the kind it implies.
 * @param {string} body
 * @returns {{ kind: Kind, test: (v: string) => boolean }[]}
 */
function dataAlternatives(body) {
  const out = [];
  for (const m of body.matchAll(/<data\s+type="([^"]+)"\s*(\/>|>([\s\S]*?)<\/data>)/g)) {
    const type = m[1];
    const pattern = /<param\s+name="pattern">([\s\S]*?)<\/param>/.exec(m[3] ?? "")?.[1];
    const byPattern = pattern ? patternTest(unescape(pattern)) : null;
    if (type in DATE_TYPES) out.push({ kind: /** @type {Kind} */ ("date"), test: (/** @type {string} */ v) => DATE_TYPES[/** @type {keyof typeof DATE_TYPES} */ (type)].test(v) });
    else if (type in NUMBER_TYPES) out.push({ kind: /** @type {Kind} */ ("number"), test: (/** @type {string} */ v) => NUMBER_TYPES[/** @type {keyof typeof NUMBER_TYPES} */ (type)].test(v) });
    else if (type === "anyURI") out.push({ kind: /** @type {Kind} */ ("reference"), test: (/** @type {string} */ v) => !/\s/.test(v) });
    else if (byPattern) {
      // A pattern that takes numerals and refuses words describes a number, as a
      // project schema writes teidata.numeric ("[\d]+"); any other is text.
      const numeric = NUMERALS.some(byPattern) && !WORDS.some(byPattern);
      out.push({ kind: numeric ? "number" : "text", test: byPattern });
    } else out.push({ kind: /** @type {Kind} */ ("text"), test: () => true });
  }
  return out;
}

/**
 * Reads a schema once and answers questions about its elements and attributes.
 * @param {string} rng the schema text, e.g. TEI All as tei_all.rng
 */
export function schemaReader(rng) {
  /** @type {Map<string, string>} */
  const defines = new Map();
  /** @type {Map<string, string>} */
  const elements = new Map();
  for (const m of rng.matchAll(/<define\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/define>/g)) {
    // A combined define adds to an earlier one of the same name.
    defines.set(m[1], (defines.get(m[1]) ?? "") + m[2]);
    const el = /^\s*<element\s+name="([^"]+)"/.exec(m[2]);
    if (el) elements.set(el[1], (elements.get(el[1]) ?? "") + m[2]);
  }

  /**
   * The attributes of a definition body with the body of each, following the
   * attribute classes it references; the first definition of a name holds.
   * @param {string} body @returns {Map<string, string>}
   */
  function attributesOf(body, seen = new Set()) {
    /** @type {Map<string, string>} */
    const out = new Map();
    // The name need not be the first attribute of the tag (a:defaultValue, xmlns:a).
    for (const m of body.matchAll(/<attribute\b([^>]*?)(?:\/>|>([\s\S]*?)<\/attribute>)/g)) {
      const name = /\sname="([^"]+)"/.exec(m[1])?.[1];
      if (name && !out.has(name)) out.set(name, m[2] ?? "");
    }
    for (const ref of body.matchAll(/<ref\s+name="(att\.[^"]+)"/g)) {
      if (seen.has(ref[1])) continue;
      seen.add(ref[1]);
      for (const [n, b] of attributesOf(defines.get(ref[1]) ?? "", seen)) if (!out.has(n)) out.set(n, b);
    }
    return out;
  }
  /** @type {Map<string, Map<string, string>>} */
  const cache = new Map();
  const attributeMap = (/** @type {string} */ element) => {
    if (!cache.has(element)) cache.set(element, attributesOf(elements.get(element) ?? ""));
    return /** @type {Map<string, string>} */ (cache.get(element));
  };

  /** An attribute body with the datatype defines it references written in, as ODD processors that do not inline them leave it. @param {string} body */
  function inlined(body, seen = new Set()) {
    return body.replace(/<ref\s+name="([^"]+)"\s*\/>/g, (whole, name) => {
      if (name.startsWith("att.") || seen.has(name) || !defines.has(name)) return whole;
      seen.add(name);
      return inlined(/** @type {string} */ (defines.get(name)), seen);
    });
  }

  /**
   * What the schema says about one attribute body.
   * @param {string} name @param {string} raw
   * @returns {Field}
   */
  function fieldOf(name, raw) {
    const body = inlined(raw);
    const description = unescape(new RegExp(`^\\s*${DOC.source}`).exec(body)?.[1] ?? "");
    /** @type {Value[]} */
    const values = [...body.matchAll(new RegExp(`<value>([^<]*)<\\/value>\\s*(?:${DOC.source})?`, "g"))].map((m) => ({ value: unescape(m[1]), meaning: unescape(m[2] ?? "") }));
    const alternatives = dataAlternatives(body.replace(DOCS, ""));
    const free = alternatives.length > 0 || /<text\s*\/>/.test(body) || !body.replace(DOCS, "").trim();
    const several = /<list>/.test(body);
    const closed = values.length > 0 && !free;
    /** @type {Kind} */
    let kind = "text";
    if (values.length) kind = "list";
    else if (alternatives.length && alternatives.every((a) => a.kind === alternatives[0].kind)) kind = alternatives[0].kind;
    else if (alternatives.some((a) => a.kind === "number") && alternatives.every((a) => a.kind === "number" || a.kind === "text")) kind = "number";
    const one = (/** @type {string} */ v) => {
      if (values.some((x) => x.value === v)) return "";
      if (closed) return `„${v}“ ist kein erlaubter Wert von @${name}, erlaubt sind ${values.map((x) => x.value).join(", ")}.`;
      if (!alternatives.length || alternatives.some((a) => a.test(v))) return "";
      if (kind === "number") return `„${v}“ ist keine Zahl, wie @${name} sie verlangt.`;
      if (kind === "date") return `„${v}“ ist kein Datum der Form JJJJ, JJJJ-MM oder JJJJ-MM-TT, wie @${name} es verlangt.`;
      return `„${v}“ entspricht nicht dem Datentyp von @${name}.`;
    };
    return {
      name,
      kind,
      several,
      closed,
      values,
      description,
      check(value) {
        const parts = several ? value.trim().split(/\s+/).filter(Boolean) : [value];
        if (!several && /\s/.test(value.trim()) && (kind === "reference" || kind === "number" || kind === "date")) return `@${name} nimmt nur einen Wert.`;
        for (const p of parts) {
          const reason = one(p);
          if (reason) return reason;
        }
        return "";
      },
    };
  }

  /**
   * For each define, the defines it references, apart from attribute classes;
   * read once, on the first question about parents.
   * @type {Map<string, Set<string>> | null}
   */
  let referrers = null;
  /** @type {Map<string, string>} the element each element define declares */
  const elementOfDefine = new Map();
  function referrersOf(/** @type {string} */ name) {
    if (!referrers) {
      referrers = new Map();
      for (const [define, body] of defines) {
        const el = /^\s*<element\s+name="([^"]+)"/.exec(body);
        if (el) elementOfDefine.set(define, el[1]);
        for (const m of body.matchAll(/<ref\s+name="([^"]+)"/g)) {
          if (m[1].startsWith("att.")) continue;
          if (!referrers.has(m[1])) referrers.set(m[1], new Set());
          /** @type {Set<string>} */ (referrers.get(m[1])).add(define);
        }
      }
    }
    return referrers.get(name) ?? new Set();
  }

  return {
    /** Every element the schema defines, sorted. */
    elementNames: () => [...elements.keys()].sort(),
    /**
     * The elements that may contain an element, sorted: those whose content
     * refers to it directly or through classes and macros. A reading of the
     * grammar's references, not of its order or counts, so it names where an
     * element may stand at all and not whether it fits at one place.
     * @param {string} element
     */
    parentsOf(element) {
      referrersOf("");
      const start = [...elementOfDefine].filter(([, name]) => name === element).map(([define]) => define);
      const seen = new Set(start);
      const out = new Set();
      const queue = [...start];
      while (queue.length) {
        for (const by of referrersOf(/** @type {string} */ (queue.shift()))) {
          if (seen.has(by)) continue;
          seen.add(by);
          const name = elementOfDefine.get(by);
          if (name) out.add(name);
          else queue.push(by);
        }
      }
      return [...out].sort();
    },
    /**
     * The elements an element may contain, sorted, read from its content as
     * parentsOf reads it the other way round.
     * @param {string} element
     */
    childrenOf(element) {
      referrersOf("");
      const start = [...elementOfDefine].filter(([, name]) => name === element).map(([define]) => define);
      const seen = new Set(start);
      const out = new Set();
      const queue = [...start];
      while (queue.length) {
        for (const m of (defines.get(/** @type {string} */ (queue.shift())) ?? "").matchAll(/<ref\s+name="([^"]+)"/g)) {
          const ref = m[1];
          if (ref.startsWith("att.") || seen.has(ref)) continue;
          seen.add(ref);
          const name = elementOfDefine.get(ref);
          if (name) out.add(name);
          else queue.push(ref);
        }
      }
      return [...out].sort();
    },
    /** The attribute names an element carries, or null when the schema has no such element. @param {string} element */
    attributeNames: (element) => (elements.has(element) ? [...attributeMap(element).keys()] : null),
    /** The English description of an element, or "". @param {string} element */
    elementDescription: (element) => unescape(new RegExp(`<element\\s+name="[^"]+"[^>]*>\\s*${DOC.source}`).exec(elements.get(element) ?? "")?.[1] ?? ""),
    /**
     * What the schema says about an attribute of an element, or null when the
     * element does not carry it.
     * @param {string} element @param {string} name
     * @returns {Field | null}
     */
    field(element, name) {
      const body = elements.has(element) ? attributeMap(element).get(name) : undefined;
      return body === undefined ? null : fieldOf(name, body);
    },
    /**
     * The reason an element with these attributes is unknown, or "".
     * @param {string} element @param {string[]} attributes
     */
    problem(element, attributes) {
      if (!elements.has(element)) return `Das Schema kennt kein Element <${element}>.`;
      const known = attributeMap(element);
      const unknown = attributes.filter((a) => !known.has(a));
      return unknown.length ? `Das Schema erlaubt an <${element}> kein ${unknown.map((a) => `@${a}`).join(", ")}.` : "";
    },
  };
}

/**
 * @param {string} rng the schema text
 * @returns {(element: string, attributes: string[]) => string} the reason an element with these attributes is unknown, or ""
 */
export const schemaChecker = (rng) => schemaReader(rng).problem;
