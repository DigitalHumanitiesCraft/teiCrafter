# Fidelity corpus: selection rule and feature matrix

This file fixes which files the fidelity comparison runs over and which features of a file it establishes, before the first run. The comparison and its command are described in [README.md](README.md). The files, their sources, licences, hashes and import days stand in [manifest.json](manifest.json).

## Selection rule

1. A file enters when it is a TEI file (`*.xml` with a `TEI` root) that this repository already holds as public data, and a notice in the repository states its source, its licence and the day it was imported. The first corpus takes the TEI files under `test/editions/szd/data/`, whose notices are `test/editions/szd/data/IMPORT.md` (source, import day and hash of each file) and `test/editions/szd/data/NOTICE.md` (licence and source of `o_szd.1222.tei.xml`). `IMPORT.md` states the licence CC BY 4.0 for every file it lists.
2. A file whose current bytes differ from the hash the notice records for its source stays out, because the notice then no longer describes these bytes. No file under `test/editions/szd/data/` is affected at the time of selection.
3. Files that are not TEI stay out: the registers under `test/editions/szd/edition/register/` (JSON, with their own notice), `index.json` and `actions.json`.
4. Nothing is fetched from the network. Which external files enter later is the maintainer's decision.
5. A feature that no selected file shows is covered by a derived variant: a selected file changed by a named rule in [fidelity.py](fidelity.py) (`derive`). A derived variant carries the licence of its base file, is marked as derived in the manifest with its base and its rule, and is regenerated on every run and checked against the hash in the manifest. No TEI is written by hand.

## Feature matrix

The comparison establishes these features for every file and reports, for each, the files that show it. A feature that no file shows is named as not shown and fails the run. A feature that only derived variants show is marked as such in the matrix and listed in the summary. Features read from the bytes come from a lexer of the comparison, which shares no code with the editor; lxml parses every file and confirms the counts of elements, comments and processing instructions that the lexer found, and it alone reports the namespaces, prefixes, the document type declaration and the internal subset. A file whose lexer counts lxml does not confirm, or that lxml cannot parse, counts as not processed.

| Group | Feature | Shown by a file that |
| --- | --- | --- |
| Encoding | `bom` | begins with the UTF-8 byte order mark |
| Prolog | `xml-declaration` | begins with an XML declaration |
| Prolog | `doctype` | has a document type declaration |
| Prolog | `doctype-internal-subset` | has a document type declaration with an internal subset |
| Line endings | `line-ending-lf`, `line-ending-crlf`, `line-ending-cr` | contains at least one LF, CRLF or lone CR |
| Line endings | `line-endings-mixed` | contains more than one of these kinds |
| Final line break | `final-line-break`, `no-final-line-break` | ends with a line break, or with another character |
| References | `charref-decimal`, `charref-hex` | contains `&#N;` or `&#xH;` in text or in an attribute value |
| References | `entityref-predefined` | contains one of `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` |
| References | `entityref-declared` | contains a reference to another named entity |
| References | `ref-in-attribute` | contains any reference inside an attribute value |
| Quoting | `quote-double`, `quote-single` | has an attribute value in double or in single quotes |
| Quoting | `attr-space-around-equals` | has white space before or after the `=` of an attribute |
| Empty elements | `empty-compact` | has an empty-element tag without white space before `/>`, as `<lb/>` |
| Empty elements | `empty-space` | has an empty-element tag with white space before `/>`, as `<lb />` |
| Empty elements | `empty-pair` | has a start tag directly followed by its end tag, as `<lb></lb>` |
| Markup | `cdata` | has a CDATA section |
| Markup | `comment` | has a comment |
| Markup | `comment-with-markup` | has a comment that contains a tag |
| Markup | `pi` | has a processing instruction other than the XML declaration |
| Namespaces | `namespace-default` | declares a default namespace |
| Namespaces | `namespace-prefixed-element` | has an element with a namespace prefix |
| Namespaces | `namespace-prefixed-attribute` | has an attribute with a namespace prefix other than `xml:` and `xmlns:` |
| Namespaces | `xml-attribute` | has an attribute in the `xml:` namespace, as `xml:id` |
| Namespaces | `xinclude` | has an `xi:include` element |
| Characters | `non-bmp` | contains a character outside the Basic Multilingual Plane |
| Characters | `non-nfc` | contains text that is not in normalisation form C |
| Characters | `bidi-control` | contains a bidirectional control character |
| Characters | `zero-width` | contains a zero-width character other than a leading byte order mark |
| Layout | `long-line` | has a line longer than 10000 bytes |
| Size | `size-small`, `size-medium`, `size-large` | has fewer than 10 kB, 10 kB to 100 kB, or more than 100 kB |

Genre and layout (indented, inline, mixed content), which the [public corpus](../../knowledge/specification.md#public-corpus) also names, are judgements about a file and not features the comparison reads from it. They stand in the manifest only where a notice states them, and the run does not report them.
