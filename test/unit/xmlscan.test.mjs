// The scanner of the library layer against two parsers that share no code
// with it (TC-SEC-02): libxml2 decides whether a text is well-formed and what
// it contains, the Lezer XML grammar where each piece of markup lies. The
// corpus is synthetic and hostile, plus one public letter of the example data.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { escapeAttribute, escapeText } from "../../docs/core/js/lib/escape.js";
import { attributeChange, elementEnd, findElement, keepsReferences, openTagAt, quietRanges, readAttribute, readTag, referenceEnd, scan, startsTagName, textProblem } from "../../docs/core/js/lib/xmlscan.js";
import { lezerMarkup, wellFormed, withDocument } from "./parsers.mjs";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8");

const CORPUS = {
  "values holding > and the other quote": `<a n="x>y" m='say "hi"' o="it's" p='a>b'><b q="&lt;c d=&quot;e&quot;&gt;"/></a>`,
  "comments and CDATA holding tags and attributes": `<TEI><!-- <titleStmt n="1"> ref="x" </titleStmt> --><p><![CDATA[<b c="d"> </p> ref='y']]></p><!----></TEI>`,
  "processing instructions": `<?xml version="1.0" encoding="UTF-8"?>\n<?xml-model href="tei.rng" type="application/xml"?>\n<a><?pi <tag attr="v"> ?><?empty?></a>\n<?after x?>`,
  "a document type declaration with an internal subset": `<!DOCTYPE TEI [\n  <!ENTITY e "<titleStmt/>">\n  <!-- ]> " -->\n  <!ATTLIST p n CDATA "a>b">\n  <?pi ]> ?>\n  <!ENTITY f '"]>'>\n]>\n<TEI><p n="1">&e;</p></TEI>`,
  "CRLF line endings": `<?xml version="1.0"?>\r\n<TEI\r\n  xmlns="http://www.tei-c.org/ns/1.0"\r\n  n="a\r\nb">\r\n  <p\r\n  >x</p\r\n  >\r\n</TEI>\r\n`,
  "a byte order mark": `﻿<?xml version="1.0" encoding="UTF-8"?>\n<a n="1"/>\n`,
  "characters outside the Basic Multilingual Plane": `<p n="\u{1D504}" \u{10000}x="\u{1F600}">\u{1D505}<hi rend="\u{1F600}&#x1F600;">x</hi><\u{10000}/></p>`,
  "white space around = and before the end": `<a  n = "1"\n\tm\t=\t'2' \n/>`,
  "namespace prefixes and xi:include": `<TEI xmlns:xi="http://www.w3.org/2001/XInclude"><xi:include href="a.xml"/><xi:include href="b.xml"></xi:include></TEI>`,
  "a public letter": LETTER,
};

/** The scanner's markup in the form the Lezer helper reports. @param {string} text */
function scannerMarkup(text) {
  const { tokens, error } = scan(text);
  assert.equal(error, null);
  return tokens.map((t) => {
    if (t.kind !== "start" && t.kind !== "empty" && t.kind !== "end") return { kind: t.kind, from: t.from, to: t.to };
    const attributes = t.kind === "end" ? [] : /** @type {any} */ (readTag(text, t.from).tag).attributes.map(({ name, nameFrom, nameTo, valueFrom, valueTo, quote }) => ({ name, nameFrom, nameTo, valueFrom, valueTo, quote }));
    return { kind: t.kind, from: t.from, to: t.to, name: t.name, attributes };
  });
}

/**
 * Elements with their depth and attribute names, comments and CDATA sections
 * as libxml2 parses them, in document order.
 * @param {string} text
 */
function libxmlContent(text) {
  return withDocument(text, (doc) =>
    doc.find("//node()").flatMap((/** @type {any} */ n) => {
      let depth = 0;
      for (let p = n.parent; p; p = p.parent) depth++;
      const kind = n.constructor.name;
      if (kind === "XmlElement") return [`${depth} ${n.namespacePrefix ? `${n.namespacePrefix}:` : ""}${n.name} ${n.attrs.map((a) => a.name).join(",")}`];
      if (kind === "XmlComment" || kind === "XmlCData") return [`${depth} ${kind} ${n.content}`];
      return [];
    }),
  );
}

/** The same content read from the scanner's tokens. Namespace declarations are no attributes for libxml2, which names attributes without their prefix. @param {string} text */
function scannerContent(text) {
  const out = [];
  let depth = 0;
  for (const t of scan(text).tokens) {
    if (t.kind === "start" || t.kind === "empty") {
      const names = /** @type {any} */ (readTag(text, t.from).tag).attributes.map((a) => a.name).filter((n) => n !== "xmlns" && !n.startsWith("xmlns:"));
      out.push(`${depth} ${t.name} ${names.map((n) => n.replace(/^[^:]*:/, "")).join(",")}`);
      if (t.kind === "start") depth++;
    } else if (t.kind === "end") depth--;
    else if (t.kind === "comment") out.push(`${depth} XmlComment ${text.slice(t.from + 4, t.to - 3)}`);
    else if (t.kind === "cdata") out.push(`${depth} XmlCData ${text.slice(t.from + 9, t.to - 3)}`);
  }
  return out;
}

for (const [name, text] of Object.entries(CORPUS)) {
  test(`the scanner agrees with both parsers: ${name}`, () => {
    assert.ok(wellFormed(text), "libxml2 accepts the corpus text");
    agree(text);
  });
}

/**
 * Confirms the scanner by both parsers. The Lezer grammar ends a document
 * type declaration at the first "]>", also inside a comment or a literal of
 * the internal subset, so its end is confirmed by libxml2 instead: the text up
 * to it is a complete prolog, one character less is not.
 * @param {string} text
 */
function agree(text) {
  const mine = scannerMarkup(text);
  const doctype = mine.find((t) => t.kind === "doctype");
  if (doctype) {
    assert.ok(wellFormed(`${text.slice(0, doctype.to)}<x/>`), text);
    assert.ok(!wellFormed(`${text.slice(0, doctype.to - 1)}<x/>`), text);
  }
  const after = doctype?.to ?? 0;
  assert.deepEqual(mine.filter((t) => t.from >= after), lezerMarkup(text).filter((t) => t.from >= after), text);
  assert.deepEqual(scannerContent(text), libxmlContent(text), text);
}

test("a comment holding the end of titleStmt is a quiet range, the real end tag is not", () => {
  const text = CORPUS["comments and CDATA holding tags and attributes"];
  const { ranges, error } = quietRanges(text);
  assert.equal(error, null);
  assert.deepEqual(ranges.map((r) => r.kind), ["comment", "cdata", "comment"]);
  for (const r of ranges) assert.ok(lezerMarkup(text).some((m) => m.from === r.from && m.to === r.to));
  const dtd = CORPUS["a document type declaration with an internal subset"];
  assert.deepEqual(quietRanges(dtd).ranges.map((r) => [r.kind, r.from]), [["doctype", 0]]);
});

test("the attribute reader tells n from the text n= inside the value of orig", () => {
  const text = `<w orig="a n='2' n=&quot;4&quot;" n="3">x</w>`;
  const { attribute } = readAttribute(text, 0, "n");
  assert.equal(text.slice(attribute.valueFrom, attribute.valueTo), "3");
  withDocument(text, (doc) => {
    assert.equal(doc.root.attr("n")?.value, "3");
    assert.equal(doc.root.attr("orig")?.value, `a n='2' n="4"`);
  });
  assert.equal(readAttribute(`<w orig="a n='2'">`, 0, "n").attribute, null);
});

test("an attribute of a named element in the header is read outside comments and values", () => {
  const text = `<TEI><!-- <teiHeader><revisionDesc status="approved"/></teiHeader> --><teiHeader n="<revisionDesc>"><fileDesc/><revisionDesc n=" status='approved'" status="draft"/></teiHeader><text><revisionDesc status="x"/></text></TEI>`;
  assert.equal(wellFormed(text), false, "libxml2 refuses < inside a value");
  // Read as the editor reads it: the element on the path, then the attribute of its tag.
  const statusOf = (/** @type {string} */ t, /** @type {string[]} */ path) => {
    const { element, reason } = findElement(t, path);
    if (!element) return { value: null, reason };
    const { attribute } = readAttribute(t, element.start.from, "status");
    return { value: attribute ? t.slice(attribute.valueFrom, attribute.valueTo) : null, reason: "" };
  };
  assert.ok(statusOf(text, ["teiHeader", "revisionDesc"]).reason, "a value holding < is not read past");
  const valid = text.replace('n="<revisionDesc>"', 'n="&lt;revisionDesc>"');
  assert.equal(statusOf(valid, ["teiHeader", "revisionDesc"]).value, "draft");
  withDocument(valid, (doc) => assert.equal(doc.get("/TEI/teiHeader/revisionDesc/@status")?.content, "draft"));
  assert.equal(statusOf(valid, ["teiHeader", "listChange"]).reason, "");
  assert.equal(statusOf(valid, ["teiHeader", "listChange"]).value, null);
});

test("an element's end is found by nesting, and a wrong end tag stops the search", () => {
  const text = `<a><b><a/><a>x</a></b><!-- </a> --></a><c/>`;
  const { element } = findElement(text, ["a"]);
  assert.equal(element?.end?.from, text.lastIndexOf("</a>"));
  assert.equal(elementEnd(text, 3).end?.from, text.indexOf("</a>"));
  assert.deepEqual(elementEnd(text, 2).end, scan(text).tokens[2], "an empty tag ends itself");
  assert.match(findElement("<a><b></a></b>", ["b"]).reason, /does not close <b>/);
  assert.match(findElement("<a></c><b/></a>", ["b"]).reason, /does not close <a>/);
  assert.equal(findElement("<a><b/></a>", ["x"]).reason, "", "absent without a reason");
});

const MALFORMED = {
  "an unterminated comment": "<a><!-- x </a>",
  "a comment holding --": "<a><!-- x -- y --></a>",
  "a comment ending in --->": "<a><!-- x ---></a>",
  "an unterminated CDATA section": "<a><![CDATA[ x </a>",
  "an unterminated processing instruction": "<a><?pi x </a>",
  "an unterminated attribute value": '<a n="x></a>',
  "an unterminated tag": '<a n="x"',
  "an unterminated end tag": "<a></a",
  "an unterminated document type declaration": '<!DOCTYPE a [<!ENTITY e "x">',
  "a duplicate attribute": "<a n='1' n='2'/>",
  "attributes without space": '<a n="1"m="2"/>',
  "an unquoted value": "<a n=1/>",
  "a < in a value": '<a n="<b>"/>',
  "a stray <": "<a>x < y</a>",
  "a <! that starts nothing": "<a><!ELEMENT a ANY></a>",
};

for (const [name, text] of Object.entries(MALFORMED)) {
  test(`the scanner fails closed on ${name}`, () => {
    assert.equal(wellFormed(text), false, "libxml2 refuses it too");
    const s = scan(text);
    assert.ok(s.error, "an error with its offset");
    const { ranges } = quietRanges(s);
    assert.deepEqual(ranges.at(-1), { kind: "unread", from: s.error.at, to: text.length });
    assert.ok(textProblem(s, text.length - 1, text.length), "nothing after the error counts as text");
  });
}

test("a helper that cannot decide returns no edit and a reason", () => {
  const text = `<TEI><!-- open <teiHeader><titleStmt></titleStmt></teiHeader>`;
  const { element, reason } = findElement(text, ["teiHeader", "titleStmt"]);
  assert.equal(element, null);
  assert.match(reason, /comment at offset 5 is not closed/);
  const change = attributeChange('<a n="1" n="2">', 0, "n", () => "3");
  assert.equal(change.change, null);
  assert.match(change.reason, /occurs twice/);
});

/** Random texts from the characters of markup, from a fixed seed. */
function* randomTexts(count) {
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const parts = ["<", ">", "/", "a", "b", " ", "=", '"', "'", "!--", "--", "?", "[CDATA[", "]]", "<a>", "</a>", "<b/>", 'n="1"', "\r\n", "\u{1F600}", "&amp;", "<!DOCTYPE a [", "]>"];
  for (let i = 0; i < count; i++) {
    let s = "<r>";
    const length = Math.floor(next() * 12);
    for (let k = 0; k < length; k++) s += parts[Math.floor(next() * parts.length)];
    yield `${s}</r>`;
  }
}

test("on random texts the scanner never throws and agrees with the parsers wherever libxml2 accepts the text", () => {
  let accepted = 0;
  for (const text of randomTexts(3000)) {
    const s = scan(text);
    if (!wellFormed(text)) continue;
    accepted++;
    assert.equal(s.error, null, text);
    agree(text);
  }
  assert.ok(accepted > 50, "the generator yields well-formed texts too");
});

test("the scanner runs in linear time on hostile input", () => {
  const n = 400000;
  const hostile = [
    `<a n="${"x".repeat(n)}`,
    "<!--".repeat(n / 4),
    "<a ".repeat(n / 3),
    `<a b="${"<a ".repeat(n / 3)}`,
    `<a${' a="x"'.repeat(n / 6).replace(/a="/g, () => `a${Math.random().toString(36).slice(2)}="`)}/>`,
    `<!DOCTYPE a [${"<!-- -->".repeat(n / 8)}`,
    `<r>${"<a>".repeat(n / 3)}`,
  ];
  for (const text of hostile) {
    const started = performance.now();
    const s = scan(text);
    quietRanges(s);
    findElement(s, ["r", "x"]);
    textProblem(s, 1, 2);
    assert.ok(performance.now() - started < 2000, `${text.slice(0, 20)}… took too long`);
  }
});

test("a passage may span empty line-break elements with or without attributes, and nothing else", () => {
  const text = `<p>H~~amb~~[?]\n        <lb/>Goetz-\n<lb n="12" break="no"/>fried<lbx/>b<p/>x <!-- c --> y <hi a="b>c">z</hi></p>`;
  const span = (/** @type {string} */ a, /** @type {string} */ b) => textProblem(text, text.indexOf(a), text.indexOf(b) + b.length, "lb");
  assert.equal(span("H~~", "fried"), "");
  assert.notEqual(span("fried", "b<p/>"), "");
  assert.notEqual(span("x ", " y"), "", "a comment is markup for an annotation");
  const inValue = text.indexOf("b>c") + 2;
  assert.notEqual(textProblem(text, inValue, inValue + 1), "", "a value holding > stays inside its tag");
  assert.notEqual(textProblem(text, inValue, inValue), "", "a caret inside a tag");
  assert.equal(textProblem(text, text.indexOf("z"), text.indexOf("z")), "", "a caret between markup and text");
});

test("an attribute change is a point change that keeps the quote and the layout of the tag", () => {
  const tag = `<date\n  when='1935' type="x"\n/>`;
  const set = (/** @type {string} */ t, /** @type {string} */ name, /** @type {string | null} */ value) => {
    const { change, reason } = attributeChange(t, 0, name, value === null ? null : (q) => escapeAttribute(value, q));
    assert.equal(reason, "");
    return change ? t.slice(0, change.from) + change.insert + t.slice(change.to) : t;
  };
  assert.equal(set(tag, "when", "it's"), `<date\n  when='it&apos;s' type="x"\n/>`);
  assert.equal(set(tag, "when", null), `<date type="x"\n/>`);
  assert.equal(set(tag, "to", '1"9'), `<date\n  when='1935' type="x" to="1&quot;9"\n/>`);
  assert.equal(set("<date/>", "when", "1"), `<date when="1"/>`);
  assert.equal(set("<date/>", "when", null), "<date/>");
});

test("escaped values come back unchanged through libxml2, and only the edited value changes", () => {
  const values = ["$&", "$1", "$$", `a"b'c`, "<tag>", "&amp;", "tab\there", "line\nbreak", "cr\rhere", "\u{1F600}", "]]>"];
  const base = `<p n="&#x1F600;&amp;" m='x'>keep &amp; &#169;</p>`;
  for (const value of values) {
    for (const name of ["n", "m", "new"]) {
      const { change } = attributeChange(base, 0, name, (q) => escapeAttribute(value, q));
      const out = base.slice(0, change.from) + change.insert + base.slice(change.to);
      withDocument(out, (doc) => assert.equal(doc.root.attr(name)?.value, value, `${name}=${JSON.stringify(value)}`));
      assert.equal(out.slice(0, change.from), base.slice(0, change.from));
      assert.equal(out.slice(change.from + change.insert.length), base.slice(change.to));
    }
    // A carriage return in text stays literal, since the editor's line-break
    // filter runs after the escaping; a parser reads it as a line feed.
    const text = `<p>${escapeText(value)}</p>`;
    withDocument(text, (doc) => assert.equal(doc.root.content, value.replace(/\r\n?/g, "\n")));
  }
});

// XML 1.0, fifth edition, productions [4] NameStartChar and [4a] NameChar,
// written out here as the specification gives them, so the test does not
// read the ranges from the code it checks.
const NAME_START = [[0x3a, 0x3a], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a], [0xc0, 0xd6], [0xd8, 0xf6], [0xf8, 0x2ff], [0x370, 0x37d], [0x37f, 0x1fff], [0x200c, 0x200d], [0x2070, 0x218f], [0x2c00, 0x2fef], [0x3001, 0xd7ff], [0xf900, 0xfdcf], [0xfdf0, 0xfffd], [0x10000, 0xeffff]];
const NAME_MORE = [[0x2d, 0x2d], [0x2e, 0x2e], [0x30, 0x39], [0xb7, 0xb7], [0x300, 0x36f], [0x203f, 0x2040]];
const within = (/** @type {number[][]} */ ranges, /** @type {number} */ c) => ranges.some(([lo, hi]) => lo <= c && c <= hi);
/** The edges of each range and the code points beside them, without surrogates, which cannot stand alone. */
const edges = [...new Set([...NAME_START, ...NAME_MORE].flatMap(([lo, hi]) => [lo - 1, lo, hi, hi + 1]))]
  // ";" ends a reference and is left out; surrogates cannot stand alone.
  .filter((c) => c > 0x20 && c !== 0x3b && !(c >= 0xd800 && c <= 0xdfff) && c <= 0x10ffff)
  .sort((a, b) => a - b);

test("TC-SEC-02 names follow NameStartChar and NameChar of XML 1.0, fifth edition, range by range, as libxml2 reads them", () => {
  /** @type {string[]} */
  const disagreements = [];
  for (const c of edges) {
    const ch = String.fromCodePoint(c);
    const hex = `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;
    for (const [where, name, expected] of /** @type {[string, string, boolean][]} */ ([
      ["first", `${ch}x`, within(NAME_START, c)],
      ["later", `x${ch}`, within(NAME_START, c) || within(NAME_MORE, c)],
    ])) {
      // A reference to a declared entity of that name, as the text view delimits it; Namespaces in XML 1.0 forbids a colon there.
      const reference = expected && c !== 0x3a;
      const scanned = referenceEnd(`&${name};`, 0).to > 0;
      const parsed = wellFormed(`<!DOCTYPE r [<!ENTITY ${name} "u">]><r>&${name};</r>`);
      // An element of that name, as the scanner reads tags; a colon is left out there, since namespaces give it a meaning of its own.
      const tag = c === 0x3a ? expected : scan(`<r><${name}/></r>`).error === null;
      const element = c === 0x3a ? expected : wellFormed(`<r><${name}/></r>`);
      if (scanned !== reference || tag !== expected) disagreements.push(`${hex} ${where}: production ${expected}, reference ${scanned}, tag ${tag}`);
      if (parsed !== reference || element !== expected) disagreements.push(`${hex} ${where}: production ${expected}, libxml2 reference ${parsed}, element ${element}`);
    }
  }
  assert.deepEqual(disagreements, []);
});

test("TC-SEC-02 references the reader found complete beyond the name rules are incomplete, as libxml2 finds them", () => {
  for (const name of ["a—b", "a’s", "—", "a　b", "̀a"]) {
    assert.equal(referenceEnd(`&${name};`, 0).to, -1, name);
    assert.ok(!wellFormed(`<!DOCTYPE r [<!ENTITY ${name} "x">]><r>&${name};</r>`), `libxml2 refuses ${name}`);
  }
  for (const name of ["\u{10000}x", "x\u{EFFFF}", "a·b", "a‿b"]) {
    assert.equal(referenceEnd(`&${name};`, 0).to, name.length + 2, name);
    assert.ok(wellFormed(`<!DOCTYPE r [<!ENTITY ${name} "x">]><r>&${name};</r>`), `libxml2 accepts ${name}`);
  }
});

test("openTagAt and startsTagName handle short probes, >256-byte tags, quoted '>' and malformed quoted '<'", () => {
  const wrap = (/** @type {string} */ s) => {
    let read = 0;
    return {
      doc: { sliceString: (/** @type {number} */ a, /** @type {number} */ b) => ((read += b - a), s.slice(a, b)) },
      read: () => read,
    };
  };
  const prose = `${"x".repeat(500)}<pb n="1r"/>hello world`;
  const p = wrap(prose);
  assert.equal(openTagAt(p.doc, prose.length), "");
  assert.ok(p.read() <= 256, `prose probe read ${p.read()} chars`);

  const wide = `<surface xml:id="s1" data-pad="${"a".repeat(320)}" n="a>b" facs="#f1"/>`;
  const w = wrap(wide);
  const head = openTagAt(w.doc, wide.indexOf('facs="#f1"'));
  assert.equal(startsTagName(head, "surface"), true);
  assert.equal(startsTagName(head, "surf"), false);

  const malformed = `<pb xml:id="p1" data-pad="${"a".repeat(300)}" n="a<b" facs="#f1"/>`;
  const m = wrap(malformed);
  assert.equal(startsTagName(openTagAt(m.doc, malformed.indexOf('facs="#f1"')), "pb"), true);
});

test("TC-NFR-01 an edit in text or in a plain value changes no identifier, pointer or include, and one in doubt may", () => {
  const text = '<p><w orig="muot" xml:id="g1" ref="#g2">muot</w> und so <!-- a --><xi:include href="a.xml" parse="xml"/><q n=\'x\' target="a #b c">e</q><s xmlns:y="urn:y" xmlns="urn:z"/></p>';
  const doc = { length: text.length, sliceString: (/** @type {number} */ a, /** @type {number} */ b) => text.slice(a, b) };
  const at = (/** @type {string} */ before, length = 0) => {
    const from = text.indexOf(before) + before.length;
    return keepsReferences(doc, from, from + length);
  };
  assert.deepEqual([at('orig="mu'), at('orig="', 4), at(">mu"), at(">", 0), at("n='x")], [true, true, true, true, true]);
  assert.deepEqual([at('orig="muot"'), at('xml:id="g'), at('ref="#g'), at("<"), at("<w o"), at("muot", 3), at('href="a'), at('parse="x'), at('target="a'), at('#b c'), at("<!-- a -"), at('xmlns:y="urn:'), at('xmlns="urn:')], Array(13).fill(false));
});
