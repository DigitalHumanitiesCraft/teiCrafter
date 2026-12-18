// Well-formedness as the check worker reads it with libxml2: every message
// keeps its level and code, a warning alone keeps a text well-formed, and a
// text counts as not checked only when libxml2 stopped at one of its limits
// before any fault, or, under a declared version 1.1, at a character that
// the two versions judge differently.

import "./german.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readXml, verdictOf } from "../../docs/core/js/wellformed.js";

const LETTER = readFileSync(new URL("../editions/szd/data/o_szd.1222.tei.xml", import.meta.url), "utf8");
const deep = (/** @type {number} */ n) => "<a>".repeat(n) + "</a>".repeat(n);
const verdict = async (/** @type {string} */ text) => verdictOf(await readXml(text));

test("the letter is well-formed and its header facts are read", async () => {
  const v = await verdict(LETTER);
  assert.equal(v.state, "ok");
  assert.match(/** @type {any} */ (v).facts.title, /\S/);
});

test("a warning alone keeps the text well-formed", async () => {
  const reading = await readXml('<a xmlns="foo"/>');
  assert.equal(reading.wellFormed, true);
  assert.deepEqual(reading.messages.map((m) => m.level), [1]);
  assert.equal((await verdict('<a xmlns="foo"/>')).state, "ok");
});

test("a fault in a document that declares XML 1.1 is shown as the fault, with its line", async () => {
  const v = /** @type {any} */ (await verdict('<?xml version="1.1"?>\n<a>\n</b>'));
  assert.equal(v.state, "error");
  assert.equal(v.error.message, "<a> aus Zeile 2 wird mit </b> geschlossen. Start- und Endtag müssen gleich heißen.");
  assert.equal(v.error.line, 3);
});

test("XML 1.1 without an error is well-formed: what 1.0 accepts, 1.1 accepts as well, save the written RestrictedChar checked apart", async () => {
  assert.equal((await verdict('<?xml version="1.1"?><a/>')).state, "ok");
});

test("a version libxml2 does not know beyond 1.x is a fault", async () => {
  const v = /** @type {any} */ (await verdict('<?xml version="2.0"?><a/>'));
  assert.equal(v.state, "error");
  assert.equal(v.error.message, "Meldung des Parsers: „Unsupported version '2.0'“");
});

test("nesting up to 2048 is well-formed under XML_PARSE_HUGE; deeper nesting is not checked when it is the only error, and a real fault besides it is shown", async () => {
  assert.equal((await verdict(`<r>${deep(300)}</r>`)).state, "ok");
  const only = /** @type {any} */ (await verdict(`<r>${deep(2100)}</r>`));
  assert.equal(only.state, "unchecked");
  assert.match(only.why, /Verschachtelungstiefe von 2048/);
  const both = /** @type {any} */ (await verdict(`<r><b></c>${deep(2100)}</r>`));
  assert.equal(both.state, "error");
  assert.equal(both.error.message, "<b> aus Zeile 1 wird mit </c> geschlossen. Start- und Endtag müssen gleich heißen.");
});

test("TC-VAL-01 duplicate xml:id, non-NCName xml:id and line numbers beyond 65535 match DOMParser well-formedness while RelaxNG still rejects duplicate xml:id", async () => {
  assert.equal((await verdict('<r><a xml:id="dup"/><b xml:id="dup"/></r>')).state, "ok");
  assert.equal((await verdict('<r><a xml:id="123"/><b xml:id="a b"/></r>')).state, "ok");
  const bigLine = /** @type {any} */ (await verdict(`<r>${"\n".repeat(70000)}<a></b></r>`));
  assert.equal(bigLine.state, "error");
  assert.equal(bigLine.error.line, 70001);

  const lib = await import("../../docs/core/vendor/libxml2-wasm/lib/index.mjs");
  const { XML_PARSE_NONET, XML_PARSE_HUGE, XML_PARSE_BIG_LINES, XML_PARSE_SKIP_IDS } = lib.ParseOption;
  const option = XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS;
  const rng = `<grammar xmlns="http://relaxng.org/ns/structure/1.0" datatypeLibrary="http://www.w3.org/2001/XMLSchema-datatypes"><start><element name="r"><oneOrMore><element name="a"><attribute name="xml:id"><data type="ID"/></attribute></element></oneOrMore></element></start></grammar>`;
  const schemaDoc = lib.XmlDocument.fromString(rng, { encoding: "utf-8", option: XML_PARSE_NONET | XML_PARSE_HUGE });
  const validator = lib.RelaxNGValidator.fromDoc(schemaDoc);
  const dupDoc = lib.XmlDocument.fromString('<r><a xml:id="dup"/><a xml:id="dup"/></r>', { encoding: "utf-8", option });
  try {
    assert.throws(() => validator.validate(dupDoc), (err) => {
      const details = /** @type {any} */ (err)?.details ?? [];
      return details.some((/** @type {any} */ d) => /ID dup redefined/.test(String(d.message ?? "")));
    });
  } finally {
    dupDoc.dispose();
    validator.dispose();
    schemaDoc.dispose();
  }
});

test("the name of a libxml2 option inside the document makes no fault a limit", async () => {
  for (const text of ["<a>&XML_PARSE_HUGE;</a>", "<XML_PARSE_HUGE></a>", '<?xml version="1.0"?><!-- Unsupported version \'1.1\' --><a></b>']) {
    assert.equal((await verdict(text)).state, "error", text);
  }
});

test("TC-VAL-01 every limit the vendored libxml2 has is not checked, by its code or by its code with the complete message, and named in words", async () => {
  const cases = [
    [`<r>${deep(2100)}</r>`, /Verschachtelungstiefe von 2048/],
    ["<!DOCTYPE a [" + Array.from({ length: 60 }, (_, i) => `<!ENTITY e${i} "${i < 59 ? `&e${i + 1};` : "x"}">`).join("") + "]><a>&e0;</a>", /Entitäten/],
  ];
  for (const [text, why] of cases) {
    const v = /** @type {any} */ (await verdict(/** @type {string} */ (text)));
    assert.equal(v.state, "unchecked", String(text).slice(0, 40));
    assert.match(v.why, /** @type {RegExp} */ (why));
  }
  // Name, comment and memory limits under XML_PARSE_HUGE (10M / 1B) are checked through verdictOf by code and message.
  assert.match(/** @type {any} */ (verdictOf({ wellFormed: false, messages: [{ level: 3, code: 110, message: "Name too long", line: 1, column: 1 }] })).why, /Namen .* 10\.000\.000 Zeichen/);
  assert.match(/** @type {any} */ (verdictOf({ wellFormed: false, messages: [{ level: 3, code: 45, message: "Comment too big found", line: 1, column: 1 }] })).why, /Kommentare nur bis zu einer Länge von 1\.000\.000\.000 Zeichen/);
  assert.match(/** @type {any} */ (verdictOf({ wellFormed: false, messages: [{ level: 3, code: 2, message: "Out of memory", line: 1, column: 1 }] })).why, /Speicher/);
  // The code of a comment that is too big also names a real fault, so only the complete message makes it a limit.
  // libxml2 reports an unterminated comment as code 45 "Comment not terminated".
  assert.equal((await verdict("<a><!-- x</a>")).state, "error");
  assert.equal((await verdict("<a><!-- x -- y --></a>")).state, "error");
});

const V11 = '<?xml version="1.1"?>\n';
const of11 = async (/** @type {string} */ body) => /** @type {any} */ (await verdict(V11 + body));
// The sentence of the case the check does not decide under 1.1: a fault in a document whose internal subset declares entities.
const ENTITIES = (/** @type {string} */ named, /** @type {number} */ line) =>
  `Die Prüfung liest XML nur nach den Regeln der Version 1.0. Das Dokument erklärt die Version 1.1 und deklariert ${named}. Der Text, den eine Entität einsetzt, kann Zeichen enthalten, die XML 1.1 erlaubt und XML 1.0 nicht, und die Prüfung kann ihn nicht nach 1.1 lesen. Deshalb kann sie den Fehler, den sie in Zeile ${line} findet, nach 1.1 weder bestätigen noch ausschließen.`;
// The sentence for a reference to a character neither version allows, which the editor finds in the text itself.
const NEITHER = (/** @type {string} */ what) => `Der Zeichenverweis verweist ${what}, und das ist in XML nicht erlaubt, weder in Version 1.0 noch in 1.1.`;

test("TC-VAL-01 under a declared version 1.1 a reference to a character 1.1 allows and 1.0 does not is well-formed in every place a reference is recognised, whatever libxml2 calls it", async () => {
  // 1.1 §2.2 [2] Char contains #x1 to #x1F, 1.0 [2] Char lacks all but #x9, #xA and #xD, and §4.1 WFC Legal Character asks only Char of a reference.
  for (const ref of ["&#1;", "&#x1F;", "&#x0000B;", "&#12;"]) {
    for (const [place, body] of [
      // [43] content: CharData | ... | Reference.
      ["content", `<a>${ref}</a>`],
      // [10] AttValue: ([^<&"] | Reference)*.
      ["attribute value", `<a b="${ref}"/>`],
      // [9] EntityValue: ([^%&"] | PEReference | Reference)*, also when no one uses the entity; libxml2 reports it from xmlParseStringCharRef.
      ["entity value, unused", `<!DOCTYPE a [<!ENTITY e "${ref}">]><a/>`],
      // §4.3.2: the replacement text of an internal entity matches [43] content, which, unlike [1] document, does not exclude RestrictedChar.
      ["entity value, used in content", `<!DOCTYPE a [<!ENTITY e "x${ref}y">]><a>&e;</a>`],
      // §4.4.5 Included in Literal: the replacement text becomes part of the attribute value [10].
      ["entity value, used in an attribute value", `<!DOCTYPE a [<!ENTITY e "${ref}">]><a b="&e;"/>`],
      // [9] EntityValue of a parameter entity.
      ["parameter entity value", `<!DOCTYPE a [<!ENTITY % p "${ref}">]><a/>`],
      // [60] DefaultDecl: AttValue [10].
      ["default of an attribute", `<!DOCTYPE a [<!ATTLIST a b CDATA "${ref}">]><a/>`],
      // [15] Comment, [16] PI and [20] CData are Char sequences in which no reference is recognised: the reference is text.
      ["comment", `<a><!--${ref}--></a>`],
      ["processing instruction", `<a><?p ${ref}?></a>`],
      ["CDATA section", `<a><![CDATA[${ref}]]></a>`],
    ]) assert.equal((await of11(body)).state, "ok", `${ref} in ${place}`);
  }
  // Under version 1.0 the same reference is a fault: 1.0 [2] Char lacks #x1.
  assert.equal((await verdict('<?xml version="1.0"?><a>&#1;</a>')).state, "error");
  assert.equal((await verdict("<a>&#1;</a>")).state, "error");
  // The version is read from [23] XMLDecl with either quote and white space around [25] Eq.
  assert.equal((await verdict("<?xml version = '1.1'?><a>&#1;</a>")).state, "ok");
  // A comment that holds the words declares nothing.
  assert.equal((await verdict('<!-- <?xml version="1.1"?> --><a>&#1;</a>')).state, "error");
});

test("TC-VAL-01 under a declared version 1.1 a fault in a document whose internal subset declares an entity is not checked, with a sentence that names the entities, since what an entity puts in is read by the rules of 1.0", async () => {
  // §4.4.5 and §4.3.2: the replacement text is parsed as [43] content, so the character stands in [40] STag, where 1.1 [3] S, [4] and [4a] do not allow it and 1.0 [3] S allows the tab.
  for (const ref of ["&#1;", "&#x1F;"]) {
    const v = await of11(`<!DOCTYPE a [<!ENTITY e "<x${ref}/>">]>\n<a>&e;</a>`);
    assert.deepEqual([v.state, v.why], ["unchecked", ENTITIES("die Entität e", 3)], ref);
  }
  // [9] EntityValue includes a character reference at once (§4.4.5 Included), so "&#38;#1;" puts the reference "&#1;" into the replacement text, which 1.1 [2] Char allows and libxml2 refuses by 1.0 [2] Char.
  for (const [body, named, line] of [
    ['<!DOCTYPE a [<!ENTITY e "&#38;#1;">]>\n<a>&e;</a>', "die Entität e"],
    ['<!DOCTYPE a [<!ENTITY e "&#x26;#x1;">]>\n<a>&e;</a>', "die Entität e"],
    // [10] AttValue inside a tag of the replacement text.
    ["<!DOCTYPE a [<!ENTITY e \"<x y='&#38;#1;'/>\">]>\n<a>&e;</a>", "die Entität e"],
    // A parameter entity [72] whose replacement text declares the general entity; only the parameter entity stands in the internal subset as written, and libxml2 names the line of the declaration it expanded.
    ["<!DOCTYPE a [<!ENTITY % p \"<!ENTITY e '&#38;#1;'>\">%p;]>\n<a>&e;</a>", "die Entität %p", 2],
    // Several entities are named, up to three, and the rest counted.
    ['<!DOCTYPE a [<!ENTITY e "&#38;#1;"><!ENTITY f "x">]>\n<a>&e;</a>', "die Entitäten e und f"],
    ['<!DOCTYPE a [<!ENTITY a "1"><!ENTITY b "2"><!ENTITY c "3"><!ENTITY d "4"><!ENTITY e "&#38;#1;">]>\n<a>&e;</a>', "die Entitäten a, b, c und 2 weitere"],
  ]) {
    const v = await of11(body);
    assert.deepEqual([v.state, v.why], ["unchecked", ENTITIES(/** @type {string} */ (named), /** @type {number} */ (line ?? 3))], body);
  }
  // Inside an attribute value of a tag of the replacement text 1.1 allows the character itself, [10] AttValue.
  assert.equal((await of11("<!DOCTYPE a [<!ENTITY e \"<x y='&#1;'/>\">]><a>&e;</a>")).state, "ok");
  // Any other fault of such a document is not decided either: the check does not expand entities to tell them apart.
  assert.deepEqual(Object.values(await of11('<!DOCTYPE a [<!ENTITY e "<x&#1;">]>\n<a>&e;</a>')), ["unchecked", ENTITIES("die Entität e", 3)]);
  assert.deepEqual(Object.values(await of11('<!DOCTYPE a [<!ENTITY e "x">]>\n<a>\n</b>')), ["unchecked", ENTITIES("die Entität e", 4)]);
  // A fault the editor finds in the text itself stays the fault, wherever libxml2 reports its first error.
  for (const [body, message] of [
    ['<!DOCTYPE a [<!ENTITY e "&#38;#1;">]><a>&e;</a>\n<b>&#0;</b>', NEITHER("auf U+0000")],
    ['<!DOCTYPE a [<!ENTITY e "&#38;#1;">]><a>&e;</a>\n<b>\u0001</b>', "Das Zeichen U+0001 darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x1;."],
  ]) {
    const v = await of11(body);
    assert.deepEqual([v.state, v.error?.message, v.error?.line], ["error", message, 3], JSON.stringify(body));
  }
  // A limit of libxml2 stays a limit, and a document without a declared entity keeps its fault.
  assert.match((await of11(`<!DOCTYPE a [<!ENTITY e "x">]><r>${deep(2100)}</r>`)).why, /Verschachtelungstiefe/);
  assert.equal((await of11("<a>\n</b>")).state, "error");
  // Under 1.0 libxml2 reads by the version declared, so its fault is the fault.
  assert.equal((await verdict('<?xml version="1.0"?>\n<!DOCTYPE a [<!ENTITY e "&#38;#1;">]><a>&e;</a>')).state, "error");
});

test("TC-VAL-01 a reference to a character neither version allows is a fault the editor finds in the text, in words, with its line and column, in every place a reference is recognised and in no other", async () => {
  // 1.1 [2] Char and 1.0 [2] Char both exclude #x0, the surrogates, #xFFFE and #xFFFF and every number beyond #x10FFFF (§4.1 WFC Legal Character).
  for (const [ref, what] of [
    ["&#0;", "auf U+0000"],
    ["&#xD800;", "auf U+D800"],
    ["&#xFFFE;", "auf U+FFFE"],
    ["&#x110000;", "auf eine Zahl jenseits von Unicode"],
    ["&#99999999999;", "auf eine Zahl jenseits von Unicode"],
  ]) {
    for (const [declaration, line] of [[V11, 2], ['<?xml version="1.0"?>\n', 2], ["", 1]]) {
      // [43] content, [10] AttValue, [9] EntityValue of a general and of a parameter entity, [60] DefaultDecl.
      for (const [body, column] of [
        [`<a>${ref}</a>`, 4],
        [`<a b="${ref}"/>`, 7],
        [`<!DOCTYPE a [<!ENTITY e "${ref}">]><a/>`, 26],
        [`<!DOCTYPE a [<!ENTITY % p "${ref}">]><a/>`, 28],
        [`<!DOCTYPE a [<!ATTLIST a b CDATA "${ref}">]><a/>`, 35],
      ]) {
        const v = /** @type {any} */ (await verdict(declaration + body));
        assert.deepEqual([v.state, v.error?.message, v.error?.line, v.error?.column], ["error", NEITHER(what), line, column], declaration + body);
      }
      // In [15] Comment, [16] PI and [20] CData it is text, since §4.1 recognises no reference there, nor in [11] SystemLiteral and [12] PubidLiteral.
      for (const body of [
        `<a><!--${ref}--></a>`,
        `<a><?p ${ref}?></a>`,
        `<a><![CDATA[${ref}]]></a>`,
        `<!DOCTYPE a SYSTEM "x${ref}"><a/>`,
        `<!DOCTYPE a PUBLIC "p" "s${ref}"><a/>`,
        `<!DOCTYPE a [<!-- ${ref} --><?p ${ref}?>]><a/>`,
      ]) assert.equal((await verdict(declaration + body)).state, "ok", declaration + body);
    }
  }
  // The first fault of the text is the one shown: a fault libxml2 finds before the reference, or the reference before a later fault.
  const [earlier, later] = [await of11("<a></b>\n&#0;</a>"), await of11("<a>&#0;\n</b>")];
  assert.deepEqual([earlier.error.message, earlier.error.line, later.error.message, later.error.line], ["<a> aus Zeile 2 wird mit </b> geschlossen. Start- und Endtag müssen gleich heißen.", 2, NEITHER("auf U+0000"), 2]);
});

test("TC-VAL-01 under a declared version 1.1 a written character is judged by the productions in every place", async () => {
  // [1] document excludes a written RestrictedChar [2a] anywhere in the document, also where 1.0 [2] Char allows it (#x7F to #x9F but #x85).
  for (const [ch, message] of [
    ["\u0001", "Das Zeichen U+0001 darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x1;."],
    ["\u0080", "Das Zeichen U+0080 darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x80;."],
    ["\u007F", "Das Zeichen U+007F darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x7F;."],
    ["\u009F", "Das Zeichen U+009F darf in einem Dokument der Version 1.1 nicht unmittelbar stehen, nur als Zeichenverweis wie &#x9F;."],
    // 1.1 [2] Char excludes #xFFFE written as well.
    ["\uFFFE", "Das Zeichen U+FFFE ist in XML nicht erlaubt, weder in Version 1.0 noch in 1.1, auch nicht als Zeichenverweis."],
  ]) {
    // Content, attribute value, comment, processing instruction, CDATA section, entity value and name.
    for (const body of [`<a>${ch}</a>`, `<a b="${ch}"/>`, `<a><!--${ch}--></a>`, `<a><?p ${ch}?></a>`, `<a><![CDATA[${ch}]]></a>`, `<!DOCTYPE a [<!ENTITY e "${ch}">]><a/>`, `<a${ch}/>`]) {
      const v = await of11(body);
      assert.deepEqual([v.state, v.error?.message, v.error?.line], ["error", message, 2], JSON.stringify(body));
    }
  }
  // A reference to #x80, #x7F or #x85 matches 1.1 [2] Char, and [1] document restricts only the written character.
  for (const body of ["<a>&#x80;</a>", '<a b="&#x7F;"/>', '<!DOCTYPE a [<!ENTITY e "&#x85;">]><a>&e;</a>']) assert.equal((await of11(body)).state, "ok", body);
  // #x85 is Char and no RestrictedChar in 1.1 [2], [2a], and 1.1 §2.11 ends a line at #x85 and #x2028, inside a tag and a declaration as well.
  for (const body of ["<a>\u0085</a>", '<a\u0085b="1"/>', '<a\u2028b="1"/>', "<a\r\u0085b='1'/>", "<a></a\u0085>", '<!DOCTYPE a [<!ENTITY\u0085e "x">]><a>&e;</a>']) assert.equal((await of11(body)).state, "ok", JSON.stringify(body));
  // 1.1 §2.11: a line end of 1.1 inside the XML declaration is a fatal error.
  assert.equal((await verdict('<?xml version="1.1"\u0085?><a/>')).state, "error");
  // Names follow 1.1 [4] NameStartChar and [4a] NameChar, the same productions as 1.0, fifth edition: #x300 may not begin a name, #x37E is in neither.
  for (const body of ["<̀a/>", "<a;/>"]) assert.equal((await of11(body)).state, "error", JSON.stringify(body));
  assert.equal((await of11("<à·/>")).state, "ok");
});

test("TC-VAL-01 under a declared version 1.1 any other error beside an allowed reference is the fault it is, at the line and column of the text", async () => {
  // WFC Entity Declared (code 26) and [10] AttValue without '<'.
  assert.equal((await of11("<a>&#1;&foo;</a>")).error.message, "Die Entität &foo; ist nicht deklariert. Das Zeichen lässt sich direkt oder als Zeichenreferenz wie &#160; schreiben.");
  assert.equal((await of11('<a b="&#1;<"/>')).error.message, "Ein „<“ steht in einem Attributwert. Dort wird es &lt; geschrieben.");
  // The same fault behind a reference of the same length that 1.0 allows is named at the same place.
  for (const [ref, allowed] of [["&#1;", "&#9;"], ["&#x1F;", "&#x20;"]]) {
    const v = await of11(`<a>\n  ${ref}</b>`);
    const w = await of11(`<a>\n  ${allowed}</b>`);
    assert.deepEqual([v.state, v.error.message, v.error.line, v.error.column], ["error", w.error.message, w.error.line, w.error.column], ref);
  }
  assert.equal((await of11("<a>\n&#1;\n&#2;</a>")).state, "ok");
});

test("TC-VAL-01 a lone surrogate is a fault named by its line and code point, and the text is not handed to libxml2, which would swallow the fault behind it", async () => {
  const v = /** @type {any} */ (await verdict("<a>\n<b>\uD800</c></b></a>"));
  assert.equal(v.state, "error");
  assert.equal(v.error.line, 2);
  assert.match(v.error.message, /U\+D800/);
  assert.match(/** @type {any} */ (await verdict("<a>\uDC00</a>")).error.message, /U\+DC00/);
  // A pair is one character.
  assert.equal((await verdict("<a>\uD83D\uDE00</a>")).state, "ok");
});

test("TC-VAL-01 an empty text is not well-formed, in words a TEI editor understands", async () => {
  for (const text of ["", "  \n"]) {
    const v = /** @type {any} */ (await verdict(text));
    assert.equal(v.state, "error");
    assert.match(v.error.message, /kein Element.*<TEI>/);
  }
});

test("TC-VAL-04 the header facts come from the first teiHeader: idno and title from its fileDesc, the status from its own revisionDesc", async () => {
  const doc = (/** @type {string} */ header, /** @type {string} */ body) => `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader>${header}</teiHeader><text><body>${body}</body></text></TEI>`;
  const facts = async (/** @type {string} */ text) => /** @type {any} */ (await verdict(text)).facts;
  const own = await facts(doc('<fileDesc><titleStmt><title>Echt</title></titleStmt><publicationStmt><idno type="objectId">o_szd.1</idno></publicationStmt></fileDesc>', '<p><title>Im Text</title><bibl><idno type="objectId">o_szd.999</idno></bibl></p>'));
  assert.deepEqual([own.title, own.idnos], ["Echt", { objectId: "o_szd.1" }]);
  // A title in the body is not the title of the document, and a revisionDesc in another namespace or outside the header is no status.
  const elsewhere = await facts(doc('<fileDesc><titleStmt/></fileDesc><x:revisionDesc xmlns:x="urn:x" status="approved"/>', '<p><title>Im Text</title></p><revisionDesc status="approved"/>'));
  assert.deepEqual([elsewhere.title, elsewhere.status], ["", ""]);
  const accepted = await facts(doc('<fileDesc><titleStmt/></fileDesc><revisionDesc status="approved"/>', "<p/>"));
  assert.equal(accepted.status, "approved");
});
test("TC-VAL-01 a version 1.x other than 1.0 and 1.1 is read by the rules of 1.0, as XML 1.0 itself provides, and checked", async () => {
  const reading = await readXml('<?xml version="1.5"?><a/>');
  assert.deepEqual(reading.messages.map((m) => [m.level, m.code]), [[1, 97]]);
  assert.equal(verdictOf(reading).state, "ok");
});
test("finding 2: the common faults are named in a German sentence, any other keeps the parser's text marked as its message", async () => {
  const message = async (/** @type {string} */ text) => /** @type {any} */ (verdictOf(await readXml(text))).error.message;
  assert.equal(await message("<TEI>\n<p>a</falsch>\n</TEI>"), "<p> aus Zeile 2 wird mit </falsch> geschlossen. Start- und Endtag müssen gleich heißen.");
  assert.equal(await message("<TEI>\n<p>a"), "Das Dokument endet, bevor <p> aus Zeile 2 geschlossen ist.");
  assert.match(await message("<TEI><p>a&nbsp;b</p></TEI>"), /^Die Entität &nbsp; ist nicht deklariert\./);
  assert.match(await message("<TEI><p>a & b</p></TEI>"), /^Ein „&“ steht ohne Namen einer Entität\. Als Zeichen wird es &amp; geschrieben\.$/);
  assert.match(await message("<TEI><p>a &b c</p></TEI>"), /^Nach „&“ und einem Namen fehlt das „;“/);
  assert.match(await message("<TEI><p>a < b</p></TEI>"), /^Ein „<“ beginnt hier keinen Tag\./);
  assert.match(await message('<TEI><p n="a<b">x</p></TEI>'), /^Ein „<“ steht in einem Attributwert\./);
  assert.equal(await message('<TEI><p n="1" n="2">x</p></TEI>'), "Das Attribut @n steht zweimal im selben Tag.");
  assert.equal(await message("<TEI><p n=1>x</p></TEI>"), "Meldung des Parsers: „AttValue: \" or ' expected“");
});
