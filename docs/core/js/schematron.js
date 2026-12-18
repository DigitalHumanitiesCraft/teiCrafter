// The project rules of an edition: the part of ISO Schematron that the XPath
// 1.0 of libxml2 evaluates without XSLT, since the browser has no XSLT
// processor to compile a Schematron with. It reads phases, patterns, rules
// with a context, scalar lets of a rule, asserts and reports with role and
// diagnostics, and messages with value-of and name. A rule takes a node only
// where no earlier rule of its pattern took it. The subset is an allow-list:
// every element and attribute of Schematron outside it is refused with its
// name, so a rules file never passes because a part of it was not read. Free
// of the DOM: the validation worker, the start of the editor and the tools
// hand it the libxml2 runtime.

import { t } from "./labels.js";

const SCH = "http://purl.oclc.org/dsdl/schematron";
const NS = { sch: SCH };
/** At most this many findings per assert or report; the rest is counted. */
const SHOWN = 50;
/** The roles that name a finding that is no error. */
const WARNING = /^(warn|warning|info|information)$/i;

/**
 * @typedef {{ rule: string, severity: "error" | "warning", message: string, line: number, more?: number }} Finding
 *   `more` counts the further places of the same check, which the finding stands for
 */

/** Attributes that only describe and change no evaluation. */
const DESCRIBING = ["id", "see", "icon", "fpi"];
/** The text of an assert, a report or a diagnostic: what may stand in it. */
const TEXT = ["value-of", "name", "emph", "dir", "span"];
/**
 * The subset: for each element of Schematron the attributes without a
 * namespace and the Schematron children it may hold. Text, foreign elements
 * and attributes in another namespace, such as xml:lang, change nothing.
 * `title` and `p` are prose, whose content is not read.
 * @type {Record<string, { attributes: string[], children: string[] | null }>}
 */
const SUBSET = {
  schema: { attributes: [...DESCRIBING, "queryBinding", "defaultPhase", "schemaVersion"], children: ["title", "ns", "p", "phase", "pattern", "diagnostics"] },
  ns: { attributes: ["prefix", "uri"], children: [] },
  phase: { attributes: DESCRIBING, children: ["active", "p", "title"] },
  active: { attributes: ["pattern"], children: [] },
  pattern: { attributes: DESCRIBING, children: ["title", "p", "rule"] },
  rule: { attributes: [...DESCRIBING, "context", "role"], children: ["let", "assert", "report", "p", "title"] },
  let: { attributes: ["name", "value"], children: [] },
  assert: { attributes: [...DESCRIBING, "test", "role", "diagnostics"], children: TEXT },
  report: { attributes: [...DESCRIBING, "test", "role", "diagnostics"], children: TEXT },
  diagnostics: { attributes: [], children: ["diagnostic"] },
  diagnostic: { attributes: [...DESCRIBING], children: TEXT },
  "value-of": { attributes: ["select"], children: [] },
  name: { attributes: ["path"], children: [] },
  emph: { attributes: [], children: [] },
  dir: { attributes: ["value"], children: [] },
  span: { attributes: ["class"], children: [] },
  title: { attributes: [], children: null },
  p: { attributes: [...DESCRIBING, "class"], children: null },
};

/** @param {any} lib @param {string} text @param {boolean} [skipIds] */
function parse(lib, text, skipIds = false) {
  const { XML_PARSE_NONET, XML_PARSE_BIG_LINES, XML_PARSE_HUGE, XML_PARSE_SKIP_IDS } = lib.ParseOption;
  const option = XML_PARSE_NONET | XML_PARSE_BIG_LINES | XML_PARSE_HUGE | (skipIds ? XML_PARSE_SKIP_IDS : 0);
  return lib.XmlDocument.fromString(text, { option, encoding: "utf-8" });
}

/** @param {any} node @param {string} name */
const attr = (node, name) => node.attr(name)?.value ?? "";

/** @param {string} what */
const unsupported = (what) => new Error(t("rules.unsupported", { what }));

/**
 * Refuses every element and attribute of Schematron outside the subset, and
 * a query binding other than XPath 1.0 or XSLT 1.0.
 * @param {any} root
 */
function checkSubset(root) {
  if (root.namespaceUri !== SCH || root.name !== "schema") throw new Error(t("rules.noSchematron"));
  const binding = attr(root, "queryBinding").toLowerCase();
  if (binding && !["xslt", "xslt1", "xpath", "xpath1"].includes(binding)) throw unsupported(`queryBinding="${binding}"`);
  /** @param {any} element */
  const visit = (element) => {
    const allowed = SUBSET[element.name];
    for (const a of element.attrs) {
      if (!a.namespaceUri && !allowed.attributes.includes(a.name)) throw unsupported(`sch:${element.name}/@${a.name}`);
    }
    if (allowed.children === null) return;
    for (const child of element.find("sch:*", NS)) {
      if (!allowed.children.includes(child.name)) throw unsupported(element.name === "schema" ? `sch:${child.name}` : `sch:${child.name} in sch:${element.name}`);
      visit(child);
    }
  };
  visit(root);
  // An element of Schematron inside a foreign element is never reached above.
  const stray = root.find("//sch:*[not(parent::sch:*)][not(self::sch:schema)]", NS)[0];
  if (stray) throw unsupported(`sch:${stray.name}`);
}

/**
 * Evaluates an expression on a node. libxml2 answers an expression it cannot
 * evaluate, such as a function of XSLT or a prefix the rules do not declare,
 * without its reason, so the expression is named instead.
 * @param {any} node @param {string} expression @param {Record<string, string>} ns
 */
function evaluate(node, expression, ns) {
  try {
    return node.eval(expression, ns);
  } catch {
    throw new Error(t("rules.badExpression", { expression }));
  }
}

/** @param {any} doc @param {string} path @param {Record<string, string>} ns */
function select(doc, path, ns) {
  try {
    return doc.find(path, ns);
  } catch {
    throw new Error(t("rules.badExpression", { expression: path }));
  }
}

/**
 * Splits a Schematron context at its top-level bars, so that a bar inside a
 * predicate or a string stays, and makes each part a path from the root.
 * @param {string} context
 */
function contextPath(context) {
  const parts = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < context.length; i++) {
    const c = context[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === "|" && depth === 0) {
      parts.push(context.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(context.slice(start));
  return parts.map((p) => p.trim()).map((p) => (p.startsWith("/") ? p : `//${p}`)).join(" | ");
}

/** A scalar value as an XPath literal. @param {string} name @param {unknown} value */
function literal(name, value) {
  if (typeof value === "boolean") return value ? "true()" : "false()";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : value > 0 ? "(1 div 0)" : value < 0 ? "(-1 div 0)" : "(0 div 0)";
  if (typeof value !== "string") throw new Error(t("rules.letNotScalar", { name }));
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat('${value.split("'").join(`', "'", '`)}')`;
}

/**
 * Puts the values of the lets into an expression in place of their
 * references, outside its string literals. XPath of libxml2-wasm takes no
 * variables, so each value enters as a literal.
 * @param {string} expression @param {Map<string, string>} values the literal of each let
 */
function substitute(expression, values) {
  if (!expression.includes("$")) return expression;
  return expression.replace(/'[^']*'|"[^"]*"|\$([A-Za-z_][\w.-]*)/g, (match, name) => {
    if (!name) return match;
    const value = values.get(name);
    if (value === undefined) throw new Error(t("rules.unknownVariable", { name }));
    return value;
  });
}

/** The patterns a phase runs. @param {any} rules @param {string} phase */
function patternsOf(rules, phase) {
  const chosen = phase === "#DEFAULT" ? attr(rules.root, "defaultPhase") || "#ALL" : phase;
  const all = rules.find("/sch:schema/sch:pattern", NS);
  if (chosen === "#ALL") return all;
  const element = rules.find("/sch:schema/sch:phase", NS).find((/** @type {any} */ p) => attr(p, "id") === chosen);
  if (!element) throw new Error(t("rules.noPhase", { phase: chosen }));
  return element.find("sch:active", NS).map((/** @type {any} */ active) => {
    const id = attr(active, "pattern");
    const pattern = all.find((/** @type {any} */ p) => attr(p, "id") === id);
    if (!pattern) throw new Error(t("rules.noPattern", { pattern: id, phase: chosen }));
    return pattern;
  });
}

/**
 * The line of a node: an attribute's is that of its element, and the
 * document node, which has no parent, takes the line of the root element.
 * @param {any} doc @param {any} node
 */
const lineOf = (doc, node) => (node.eval("count(parent::node()) = 0") ? doc.root.line : node.line || node.parent?.line || 0);

/** An identity of a node within its document, for the first match of a pattern. @param {any} node */
const identity = (node) => node._nodePtr;

/**
 * Reads a Schematron as the editor evaluates it: refuses what lies outside
 * the subset and every phase that names a pattern it lacks, and gives the
 * ids of its phases, for the slot of an edition to be checked against.
 * @param {any} lib the libxml2-wasm module @param {string} schematron
 * @returns {{ phases: string[] }}
 */
export function inspectRules(lib, schematron) {
  const rules = parse(lib, schematron);
  try {
    checkSubset(rules.root);
    const phases = rules.find("/sch:schema/sch:phase", NS).map((/** @type {any} */ p) => attr(p, "id"));
    for (const phase of phases) patternsOf(rules, phase);
    return { phases };
  } finally {
    rules.dispose();
  }
}

/**
 * Evaluates a phase of a Schematron over a well-formed document.
 * @param {any} lib the libxml2-wasm module
 * @param {string} xml the document @param {string} schematron the rules
 * @param {string} phase the id of a phase, #DEFAULT or #ALL
 * @returns {Finding[]} in the order of patterns, rules and checks
 */
export function evaluateRules(lib, xml, schematron, phase) {
  const rules = parse(lib, schematron);
  let doc = null;
  try {
    checkSubset(rules.root);
    /** @type {Record<string, string>} */
    const ns = {};
    for (const n of rules.find("/sch:schema/sch:ns", NS)) ns[attr(n, "prefix")] = attr(n, "uri");
    /** @type {Map<string, any>} */
    const diagnostics = new Map(rules.find("/sch:schema/sch:diagnostics/sch:diagnostic", NS).map((/** @type {any} */ d) => [attr(d, "id"), d]));
    const patterns = patternsOf(rules, phase);
    doc = parse(lib, xml, true);
    /** @type {Finding[]} */
    const findings = [];
    for (const pattern of patterns) {
      /** The nodes an earlier rule of this pattern took. */
      const taken = new Set();
      for (const rule of pattern.find("sch:rule", NS)) {
        const context = attr(rule, "context");
        if (!context) throw new Error(t("rules.noContext"));
        const nodes = select(doc, contextPath(context), ns).filter((/** @type {any} */ n) => !taken.has(identity(n)));
        for (const n of nodes) taken.add(identity(n));
        const lets = rule.find("sch:let", NS);
        for (const check of rule.find("sch:assert | sch:report", NS)) {
          const fails = check.name === "report";
          const extra = attr(check, "diagnostics").split(/\s+/).filter(Boolean).map((id) => {
            const found = diagnostics.get(id);
            if (!found) throw new Error(t("rules.noDiagnostic", { id }));
            return found;
          });
          /** @type {{ node: any, values: Map<string, string> }[]} */
          const hits = [];
          for (const node of nodes) {
            /** @type {Map<string, string>} */
            const values = new Map();
            for (const l of lets) {
              const name = attr(l, "name");
              values.set(name, literal(name, evaluate(node, substitute(attr(l, "value"), values), ns)));
            }
            if (evaluate(node, `boolean(${substitute(attr(check, "test"), values)})`, ns) === fails) hits.push({ node, values });
          }
          const id = attr(check, "id") || attr(rule, "id") || attr(pattern, "id");
          const severity = WARNING.test(attr(check, "role") || attr(rule, "role")) ? "warning" : "error";
          for (const { node, values } of hits.slice(0, SHOWN)) {
            const text = [check, ...extra].map((part) => message(part, node, values, ns)).filter(Boolean).join(" ");
            findings.push({ rule: id, severity, message: text, line: lineOf(doc, node) });
          }
          if (hits.length > SHOWN) {
            const more = hits.length - SHOWN;
            findings.push({ rule: id, severity, message: t("rules.more", { count: more }), line: lineOf(doc, hits[SHOWN].node), more });
          }
        }
      }
    }
    return findings;
  } finally {
    doc?.dispose();
    rules.dispose();
  }
}

/**
 * The text of an assert, a report or a diagnostic for one node, with value-of
 * and name evaluated there, and its white space collapsed.
 * @param {any} check @param {any} node @param {Map<string, string>} values @param {Record<string, string>} ns
 */
function message(check, node, values, ns) {
  const parts = check.find("text() | *", NS).map((/** @type {any} */ part) => {
    if (part.namespaceUri !== SCH) return part.content;
    if (part.name === "value-of") return String(evaluate(node, `string(${substitute(attr(part, "select"), values)})`, ns));
    if (part.name === "name") return String(evaluate(node, `name(${substitute(attr(part, "path"), values)})`, ns));
    return part.content;
  });
  return parts.join("").replace(/\s+/g, " ").trim();
}
