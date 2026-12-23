// The texts of the interface (js/labels.js, core/labels/*.json): both
// languages hold the same keys with the same places, every key the code looks
// up exists and every key is looked up, no text for people is left in the
// modules, and t() fills places as text with the forms of the language.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { list, setLabels, t } from "../../docs/core/js/labels.js";

const core = fileURLToPath(new URL("../../docs/core/", import.meta.url));
const read = (/** @type {string} */ path) => readFileSync(join(core, path), "utf8");
const en = JSON.parse(read("labels/en.json"));
const de = JSON.parse(read("labels/de.json"));
const modules = [...readdirSync(join(core, "js")).map((f) => `js/${f}`), ...readdirSync(join(core, "js/lib")).map((f) => `js/lib/${f}`)].filter((f) => f.endsWith(".js"));

/** The places of a text, of all its plural forms. @param {string | Record<string, string>} entry */
const places = (entry) => [...new Set((typeof entry === "string" ? [entry] : Object.values(entry)).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();

/**
 * The code with its comments blanked, so that a key or a text named in a
 * comment counts for nothing: block comments that open a line and line
 * comments after white space, which leaves an Accept header or an address in a string alone.
 * @param {string} text
 */
const code = (text) => text.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[ \t])\/\/.*$/gm, "$1");

/** Every string and template literal of the modules, with where it stands. */
const literals = modules.flatMap((file) => {
  const text = code(read(file));
  return [...text.matchAll(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g)].map((m) => ({ file, line: text.slice(0, m.index).split("\n").length, value: m[0].slice(1, -1), template: m[0][0] === "`" }));
});

const namespaces = new Set(Object.keys(en).map((k) => k.split(".")[0]));
/** Each quoted name of a key in the code, also inside the places of a template literal; a dotted name counts when it lies in a namespace of the texts and is no file name such as "edition.js". */
const named = modules.flatMap((file) => {
  const text = code(read(file));
  return [...text.matchAll(/["'`]([a-z][a-zA-Z]*(?:\.[a-zA-Z0-9]+)+)["'`]/g)]
    .filter((m) => namespaces.has(m[1].split(".")[0]) && !/\.(js|json|xml|html|css)$/.test(m[1]))
    .map((m) => ({ file, line: text.slice(0, m.index).split("\n").length, key: m[1] }));
});
/** The start of a key a template literal builds, as t(`since.${savedBy}`) does. */
const prefixes = modules.flatMap((file) => [...code(read(file)).matchAll(/`([a-z][a-zA-Z]*(?:\.[a-zA-Z0-9]+)*\.)\$\{/g)].map((m) => m[1])).filter((p) => namespaces.has(p.split(".")[0]));
/**
 * Every key a template literal can build, by its start: the values the code
 * puts behind it. A start the code uses that is missing here fails, so each
 * built key is checked as if it were written out.
 */
const BUILT = {
  "kind.": ["text", "list", "reference", "date", "number"],
  "since.": ["opening", "creating", "saving"],
  "pseudonym.without.": ["save", "accept"],
  "pseudonym.set.": ["save", "accept"],
  "view.": ["xml", "text"],
  "textview.nothing.": ["written", "deleted", "replaced", "moved"],
  "textview.inside.": ["comment", "pi", "cdata", "reference", "badge", "delimiter"],
  "textview.stays.": ["line", "page", "column"],
  "textview.breakGone.": ["line", "page", "column"],
  "textview.quiet.": ["comment", "pi", "cdata"],
  "textview.beside.": ["comment", "pi", "cdata"],
  "textview.forbidden.": ["typed", "pasted", "dropped"],
  "textview.forbiddenAt.": ["typed", "pasted", "dropped"],
  "date.form.": ["when", "range", "span"],
  "date.caption.": ["when", "from", "to", "notBefore", "notAfter"],
  "handin.": ["word", "entry", "place", "mark", "removed", "emptied", "file", "unreadable", "broken", "doubleId", "lostPointer", "record", "takenOver", "worksOn", "sectionTaken", "changedByOthers"],
  "store.": ["changed", "signIn", "offline", "forbidden", "missing", "tooLarge", "busy", "unavailable", "encoding", "overtaken", "refused"],
};
const built = Object.entries(BUILT).flatMap(([prefix, values]) => values.map((v) => prefix + v));
const shell = [...read("shell.html").replace(/<!--[\s\S]*?-->/g, "").matchAll(/\{\{([\w.]+)\}\}/g)].map((m) => m[1]);

test("both languages hold the same keys, each with the same places and with an other form where it has plural forms", () => {
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en)) {
    assert.deepEqual(places(de[key]), places(en[key]), key);
    for (const entry of [en[key], de[key]]) if (typeof entry === "object") assert.equal(typeof entry.other, "string", key);
  }
});

test("labels use no middle dot, no em or en dash as punctuation, consistent du-form in German, and English quotation marks in English", () => {
  const flat = (/** @type {Record<string, string | Record<string, string>>} */ map) =>
    Object.entries(map).flatMap(([key, entry]) => (typeof entry === "string" ? [[key, entry]] : Object.entries(entry).map(([form, text]) => [`${key}.${form}`, text])));
  const problems = [];
  for (const [key, text] of flat(de)) {
    if (/[·–—]/.test(text)) problems.push(`de:${key} holds forbidden punctuation`);
    if (/\b(Ihr|Ihrem|Ihren|Ihres|Ihrer|Ihnen)\b/.test(text)) problems.push(`de:${key} uses formal address`);
  }
  for (const [key, text] of flat(en)) {
    if (/[·–—„]/.test(text)) problems.push(`en:${key} holds forbidden punctuation`);
  }
  assert.deepEqual(problems, []);
});

test("every key the code and the shell look up exists, and every key is looked up", () => {
  const missing = [
    ...named.filter(({ key }) => !Object.hasOwn(en, key)).map(({ file, line, key }) => `${file}:${line} ${key}`),
    ...shell.filter((key) => !Object.hasOwn(en, key)).map((key) => `shell.html {{${key}}}`),
    ...prefixes.filter((prefix) => !Object.hasOwn(BUILT, prefix)).map((prefix) => `the keys built from ${prefix} are not listed in BUILT`),
    ...built.filter((key) => !Object.hasOwn(en, key)).map((key) => `built ${key}`),
  ];
  assert.deepEqual(missing, []);
  const used = new Set([...named.map((n) => n.key), ...shell, ...built]);
  const unused = Object.keys(en).filter((k) => !used.has(k));
  assert.deepEqual(unused, []);
});

/**
 * Messages that are no text for people, each with the reason: the scanner
 * reasons stand in parentheses inside a sentence of the interface, and the
 * other two name a broken installation for whoever maintains it.
 */
const NOT_FOR_PEOPLE = [
  { file: "js/lib/xmlscan.js", reason: "scanner reasons, quoted inside a sentence of the interface" },
  { file: "js/edition-check.js", value: /^edition\.schema\.json: \$\{ref\} is not defined$/ },
  { file: "js/editor.js", value: /^The end tag completion of @codemirror\/lang-xml was not found\.$/ },
];

test("no text for people is left in the modules", () => {
  const german = /[äöüÄÖÜß„“]|\b(der|die|das|und|nicht|ist|ein|eine|wird|Bitte|Datei|Seite|kein|keine|oder|mit|für)\b/;
  const english = /\b(the|is|are|not|was|could|please|cannot)\b/i;
  const left = literals.filter((l) => {
    if (l.file === "js/labels.js" || NOT_FOR_PEOPLE.some((n) => n.file === l.file && (!n.value || n.value.test(l.value)))) return false;
    // A pattern that reads a marker of either language, such as „[Seite 2]“, is no text.
    if (/^\^|\\s/.test(l.value)) return false;
    const words = l.value.replace(/\$\{[^}]*\}/g, " ").split(/\s+/).filter((w) => /^[A-Za-zÄÖÜäöüß]{2,}[.,:;!?]?$/.test(w));
    return german.test(l.value) || (words.length >= 3 && english.test(l.value));
  });
  assert.deepEqual(left.map((l) => `${l.file}:${l.line} ${l.value}`), []);
});

test("t fills places as text, picks the plural form, formats numbers in the language and falls back to the key", () => {
  try {
    assert.equal(t("state.open", { count: 1 }), "1 open spot");
    assert.equal(t("state.open", { count: 12345 }), "12,345 open spots");
    assert.equal(t("facsimile.page", { label: "<b>2</b>" }), "Page <b>2</b>");
    assert.equal(t("no.such.key"), "no.such.key");
    assert.equal(list(["a", "b", "c"]), "a, b, and c");
    setLabels("de", de, { "state.ready": "Fertig" });
    assert.equal(t("state.open", { count: 1 }), "1 offene Stelle");
    assert.equal(t("state.open", { count: 12345 }), "12.345 offene Stellen");
    assert.equal(t("check.timeout", { what: "x", seconds: 1.5 }).includes("1,5"), true);
    assert.equal(t("state.ready"), "Fertig");
    assert.equal(list(["a", "b", "c"]), "a, b und c");
  } finally {
    setLabels("en", en);
  }
});

test("the edition names its language from those the core ships, and a text it overrides by a key the core has, with the places of that key", async () => {
  const { checkEdition } = await import("../../docs/core/js/edition-check.js");
  const schema = JSON.parse(read("edition.schema.json"));
  const base = { name: "E", product: "P", storageKey: "k", schemas: [{ url: "s.rng", label: "S", fallback: true }] };
  assert.deepEqual(checkEdition({ ...base, language: "de", labels: { "check.button": "Los", "state.open": { one: "{count} Stelle", other: "{count} Stellen" } } }, schema), []);
  const [language] = checkEdition({ ...base, language: "fr" }, schema);
  assert.equal(language.slot, "language");
  assert.match(language.hint ?? "", /^Expected is en or de\./);
  assert.deepEqual(
    checkEdition({ ...base, labels: { "check.butten": "Go", "state.open": { one: "{count} spot {where}", other: "{count} spots" } } }, schema).map((p) => [p.slot, p.reason, p.hint]),
    [
      ["labels.check.butten", "is not a text of the editor", "Expected is a key of core/labels/en.json."],
      ["labels.state.open", "names {where}, which this text does not have", "This text has {count}."],
    ],
  );
});
