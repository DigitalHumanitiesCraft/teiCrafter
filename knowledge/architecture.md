---
title: teiCrafter Architecture
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Architecture
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/architecture
status: draft
created: 2026-02-05
updated: 2026-12-16
language: en
topics: ["[[Software Architecture]]", "[[TEI XML]]"]
related: [specification, data, design, testing, derivation, plan]
---

# teiCrafter Architecture

This document describes the architecture of the editor core, whose requirements stand in the [specification](specification.md). It describes the target that the [plan](plan.md) builds from the starting state under [`docs/core/`](architecture.md#layout-of-the-core), and names where the starting state differs.

## Conceptual model

The core works with the concepts below. Each is defined by what it guarantees, what the core owns and what an edition sets. The core knows no genre. An edition chooses the elements and attributes of TEI its texts need, and the concepts are the general abilities with which the core serves that choice ([project](project.md#purpose-and-scope)). The concepts describe the target. How far the present code is from them stands in one block at the end of this section, and the evidence, with file and line, in the [report of 2026-12-16](../reports/core-model-inventory-2026-12-16.md). Several special cases of today fold into the model, the fixed dialog kinds, the rule for unlinked marks, the line-break exception for selections and the SZD page logic. What stays out stands under [not part of version 1.0](specification.md#not-part-of-version-10).

```
                 edition (one folder, edition.js fills the slots)
                   |  chosen elements and attributes  labels  registers
                   |  actions  text roles  open work  checks  image source
                   |  documents  schema set  hosts
                   v
 +---------------- core -----------------------------------------------+
 |  document = raw string (canonical) -> one EditorState               |
 |     |-- presentation: XML | text (one text role per element)       |
 |     |-- passage  --wrapped by-->  action  --creates-->  mark        |
 |     |                               |                    |          |
 |     |                     attribute rules  <--edits------+          |
 |     |                     value editor (text, list, reference,      |
 |     |                     date, number) --reference--> register     |
 |     |-- finding <-- check (well-formedness, schema, references,     |
 |     |                      open work, edition checks)               |
 |     |-- proposal (anchored by text or xml:id, applies an action)    |
 |     |-- working state -> acceptance (written into revisionDesc)     |
 |     '-- page (pb) -> page image (from the edition's image source)   |
 +---------------------------------------------------------------------+
```

### Document

The raw string of one TEI file as it was read, edited through one editor state and saved back unchanged outside the deliberate edits ([editor state and positions](#editor-state-and-positions), [save path](#operations-and-the-save-path)). The core owns reading, the state, the undo history and saving, and an edition sets nothing here. Version 1.0 shows one `text` of a file. Several texts in one file follow when an edition needs them, and a `teiCorpus` file is then one document with one working state in its corpus header ([decisions of the session](project.md#decisions-of-the-session)).

### Edition

One folder beside the core whose module `edition.js` fills named slots, the places where an edition sets something, with data or pure functions of the document text or of facts derived from it ([edition contract](#edition-contract)). The edition names the elements and attributes it uses, and the core offers nothing else in its interface. An edition holds no configuration language and changes nothing outside its folder, an absent slot switches its feature off, and a slot that no edition or trial uses does not enter version 1.0 (TC-EDN-01, TC-EDN-02).

### Presentation and text role

A way of showing the one document. Version 1.0 has the XML view and the text view. The text view hides markup by decoration and gives each element one text role, which the edition assigns by element name.

- `block` starts a new block, `break` is a line or page break, `cell` stays on the line of its row with a visible separator across which typing is refused, `mark` is an annotation, `hidden` is drawn as nothing and protected against removal, and an element without a role is `inline`.
- The text view shows the `text` of the document with its `front` and `back`. The edition may narrow this to one part.
- A block takes its direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, and arrow keys move the caret visually.
- The edition sets the roles, the mark styles, which child of a `choice` is shown, and whether elements are joined by their `@join` value. The hidden child of a `choice` is protected like any hidden markup.

### Passage

A range of the document that an action may wrap, because every element inside it is complete, its start tag and end tag both inside the range. Empty elements count as complete. Wrapping a passage keeps the document well-formed and its text unchanged. The core owns the test, and an edition may restrict passages further, as the SZD edition restricts them to ranges without markup apart from `lb`.

### Mark

An element in the shown part whose text role is `mark`. A mark is found again from the document after every edit and has no stored identity. The core finds marks and hosts the mark card, in which the attributes of every mark are read and changed. A caret inside nested marks opens the innermost, with a way to the enclosing one. The edition sets which elements are marks and how they look.

### Action

An entry of the action registry that describes a kind of mark by its element name and, where needed, fixed attribute values. The entry serves the marks it creates and the marks found in a file, and where several entries match a mark, the most specific applies. It names the attribute rules of its element and, where it applies, a text pattern that suggests it. An action wraps a passage in a new mark or sets attributes of an existing mark, and writes only its own element and attributes, in the order of the registry and escaped. The core owns the registry format, its check against the schema and the two operations, and the edition supplies the registry ([data](data.md#action-registry)).

### Attribute rule and value editor

The registry names the elements a project uses and, for each, the attributes it edits. What the registry leaves out the core takes from the RELAX NG schema of the edition, which it already loads for validation: the value kind of an attribute, whether it takes one value or several, the allowed or suggested values and the English description. The operator settled this on 2026-12-16 on the evidence of an [examination of TEI](#value-kinds-from-the-schema).

- The kinds are `text`, `list` (one of the listed values, or a suggested list with free entry), `reference` (a pointer into a register), `date` (in version 1.0 `YYYY`, `YYYY-MM` and `YYYY-MM-DD`) and `number` (what `teidata.numeric` accepts). An attribute whose datatype fits none of them is edited as `text` and checked by validation.
- A registry entry may state a kind and values. A kind that contradicts the schema is refused with a reason, so that `number` on an attribute that the schema types as text never reaches the editor. Values of the project, such as a closed list narrower than the suggestion of TEI, stay in the registry.
- A reference attribute names its registers, a register file of the edition or any list of elements with `xml:id` in the document that the edition selects.
- An attribute rule states whether the attribute is required. Several attributes may form a required group of which one suffices, as `when`, `from`, `to`, `notBefore` and `notAfter` of a date.
- A value is checked against its kind before it is written.
- The core owns the five value editors. The edition sets the rules, the words its date parser understands, and whether an incomplete date is completed from the date of the document.

The schema cannot give the choice of attributes, the project's own value lists, the register of a reference, labels or shortcuts, which is why they stay in the registry. TEI All allows almost every element almost everywhere, so the fields an editor shows start from the registry and never from TEI All. The completion of the XML view offers the elements and attributes of the registry, and with a project schema, an entry of the schema set not marked as fallback, what that schema allows. The machine-readable specification of the Guidelines is not shipped.

#### Value kinds from the schema

The examination read the vendored `tei_all.rng` of TEI P5 4.11.0, the specification files of the same release and the schema of a project narrower than TEI All. The RELAX NG yields the kinds from its inlined datatypes, `anyURI` a reference, `date` and `gYear` a date, `decimal` and `nonNegativeInteger` a number, a choice of values a list, and a choice of values beside a datatype a suggested list. It resolves inheritance through the attribute classes, which `schema.js` already follows. The datatypes leave open what is a fact of the project, among them a tag set for a text attribute, a word written as a pointer into the project's own taxonomy and units outside the suggestion of TEI. The machine-readable specification adds German descriptions for only part of the elements and attributes, too few to serve as interface text. The evidence stands in a working note of the session and was not committed.

### Register

A list of entries, each with an identifier, a label and a kind, that a `reference` attribute may point to. Its source is a register file beside the document, any list of elements with `xml:id` that the edition names, in the document or beside it and read from the current text, or an authority service. The core owns search with folding by Unicode decomposition and the reference editor, and asks an authority service only when the edition names its host and the person editing asks. The edition sets the registers, their sources, the reference form and the label of an entry.

### Finding

A statement of a check about a place in the document, with a range, a message and a weight. A finding of weight `error` prevents acceptance, and a finding of weight `work` is open work, a place where someone still has to decide something. The core checks well-formedness, the schema set, references that point to nothing in the document, which are an error unless the edition names the attribute as holding no reference within the document, and marks that lack a required attribute. The edition adds text patterns for open work, such as the markers of handwritten text recognition in the SZD edition, and pure functions that return findings. A check changes nothing and runs in the check worker within a time limit ([workers](#workers)).

### Proposal

An edit suggested from outside the editor that the person editing accepts or rejects. It applies one action, so it wraps a passage or sets attributes of an element. A proposal that wraps is anchored by text, through an offset, the text before and after, or an occurrence. A proposal that sets attributes is anchored by the `xml:id` of the element where it has one, else by the text anchor together with the element name, and is withdrawn when the tag of the element changes. A proposal whose anchor no longer matches cannot be placed, and accepting one is an ordinary undoable transaction. The format is `teicrafter-proposals/0.2` ([data](data.md#proposal-file)).

### Working state and acceptance

The working state summarises the findings and the recorded status of the document, and acceptance records that a person has checked it, both in `revisionDesc` of the document's header. Acceptance is possible only when the checks the edition requires have passed (TC-VAL-03). The core computes the state and writes the edits, and the edition sets the wording of the note and the reviewer roles ([data](data.md#editor-record-and-working-state)).

### Page and page image

A page is the stretch of the shown part from one `pb` to the next, counted with the scanner. Its image comes from the edition's image source, either IIIF from a manifest or an identifier pattern, or an image file named by a `graphic` in a `facsimile/surface` and tied to the `pb` through `pb/@facs` or `surface/@start`. A local image is read only from a folder the person editing has opened, where the path of the `graphic` is resolved by the longest ending of that path that exists in the folder. An ambiguous or missing image is stated.

### Collection

The documents an edition offers in its document list, given by the edition module, which names their paths, with identifiers, titles and groups ([data](data.md#document-index)).

### Distance of the present code

The present code under `docs/core/js` is the SZD editor and reaches the model only for the document, the action that wraps, the working state, acceptance and IIIF page images. `source.js` plays the edition inside the core ([layout](#layout-of-the-core)). The text view knows no `cell` role, shows both children of a `choice`, only the first `body` and the source whitespace between elements joined by `@join`, gives no block a direction and takes its mark styles from `editor.js`. A passage may hold no tag apart from `lb`. Actions open one of five fixed dialogs (`none`, `person`, `organisation`, `place`, `date`), a registry entry is matched by element name alone, the mark card edits only marks whose action has a dialog, and the date check accepts `YYYY`, `YYYY-MM` and `YYYY-MM-DD` through the date dialog only. Registers are JSON files, the authority service is fixed to lobid-gnd, and search folding drops every letter outside `a-z0-9`. Open work for missing references is a rule for `@ref` and dates in `source.js` and the composition root, and only the first header is excluded from its search. Proposals can only wrap. Pages are counted by a pattern in the raw text, and local page images are not shown. The tools that import documents and build the document index accept identifiers of the form `o_szd.N` only. The acceptance note and the reviewer roles are fixed in `app.js`. The [known deviations](specification.md#known-deviations-of-the-starting-state) name the requirements this concerns, and the [plan](plan.md#version-020) the packages that close the distance.

## Layout of the core

This section describes the layout of version 0.2.0, and its last paragraph the present code.

```
docs/                       the runnable editor, static files without a build step, served by GitHub Pages
  index.html                small stub that loads core/js/boot.js
  core/                     the core, copied into an edition repository as a whole, never changed by a project
    VERSION.json            core version and the commit it was built from
    MANIFEST.sha256         hash of every core and vendored file
    edition.schema.json     schema of the slots of an edition
    js/
      boot.js               imports ../../edition/edition.js, checks the slots, starts the composition root
      app.js                composition root: the only module that reads the edition
      lib/                  library layer, free of DOM, edition and vendor imports
      ...                   interface modules
    css/  vendor/  schemas/ styles, CodeMirror, OpenSeadragon, libxml2-wasm and TEI All with licences
    labels/                 en.json and de.json, the texts of the interface
  edition/                  the project's only folder of adaptation
    edition.js              fills the named slots, among them the chosen elements and attributes, the
                            language, the paths of the documents, schema set, acceptance, image source,
                            registers, authorities, roles, open work and text view
    actions.json            the registry
    ...                     registers, optional labels
  data/                     the project's documents, at the paths edition.js names
test/                       unit, browser and fidelity checks
  editions/                 editions the tests use
    szd/                    the SZD edition with edition/ and data/, until szd-teiCrafter runs on the core
tools/                      document index, manifest of hashes, checks, fidelity comparison
```

In this repository `docs/edition/` and `docs/data/` hold a small edition for a poem as the example. An edition repository takes `docs/core/` unchanged and replaces `docs/edition/` and `docs/data/`. The SZD edition keeps its documents at their paths in its own repository, because its module names them.

A changed core file turns the check of the hash list red. That is intended: a correction is made in this repository and reaches an edition as a new copy of the core. No update tool and no contract number exist beside the version, because the history of this repository already records what changed between two versions.

In the present code the import lies under `core/docs/`, the edition is the module `source.js` inside the core, and `index.html` belongs to the edition. `app.js` imports the edition, and the check worker imports it for the detectors of open work, where the target passes the rules in a message. The boundary therefore exists in the import graph of the page and is missing in the folders and in the worker. Step 1 of [version 0.2.0](plan.md#version-020) moves the code into the layout without a change of behaviour, and a run against the SZD editor at commit `2db102b` shows that. The frozen application, the paused library and their tests leave the current state in the same step and stay in Git history, last whole at commit `0c0922a`.

## Library layer

This section describes the target, and its last paragraph the present code.

`core/js/lib/` holds what works on text and bytes alone. A structure check enforces its rule: no import from outside `lib/`, no `document` or `window`, no vendored library, no interface text. The layer is written once, in this repository. An editor that is not an edition of the core, as the Wenzelsbibel editor, copies a module at a named commit and records that commit, so that the same module is not written twice.

The last column of the table names where the code of each module comes from.

| Module | Task | Taken from |
| --- | --- | --- |
| `xmlscan.js` | One tokenizer without regular expressions for tags, comments, CDATA sections, processing instructions and the document type declaration with its internal subset, a sequential reader of the attributes of one tag, and helpers that find an element by its path, read or change one attribute as a point change, say why a range is not character data and delimit a character reference by the name rules of XML 1.0, fifth edition, which the tokenizer follows range by range for every name. It stops at the first construct it cannot read and returns the offset and the reason, and from there on the text counts as unread. It imports nothing, because other editors copy it unchanged | Written new in `docs/core/js/lib/` |
| `escape.js` | Escaping of inserted text and attribute values, decoding of a value as written, and the check for characters that XML forbids, which returns the place of the first | Written new in `docs/core/js/lib/` |
| `bytes.js` | Decoding and encoding without normalisation, the guarded write with the check that the text can be encoded and the reading back after the write | Wenzelsbibel `filebytes.js`, same logic as the core's `files.js` |
| `diff.js` | Line comparison and conflict markers | Either editor |
| `header.js` | Working state, acceptance, withdrawal, editor record and role declaration as planned operations | `state.js` of both editors and the role declaration of the proposal layer, moved onto `xmlscan.js` |
| `pages.js` | Page index kept through edits | Wenzelsbibel `tei.js`, made aware of comments |
| `operations.js` | Planning of named operations with their changes and the identifiers they declare | Action registry of the core |
| `worker-client.js` | One client for workers with request identifiers, time limit and replacement of a worker that hangs | Written in `docs/core/js/lib/` after the Wenzelsbibel `check.js` |

Several independent readers of the same XML can disagree about where an element lies, and a comment or an attribute value in a document then redirects an edit, which TC-SEC-02 excludes. Every reader that decides where the editor writes therefore becomes a caller of `xmlscan.js`. In the present code these are the role declaration, the attribute setter, the stored status, the acceptance, the withdrawal, the work record, the placing of proposals, the check of a selection and the text view, which takes the part it shows, the offsets of its marks, its references and the check of every place it writes to from the tokens of the scanner. The text view admits an exact list of user events, judges each change by what the view draws for the source it would remove, and moves a caret that lies before the first or behind the last visible text to that text. The proposal layer looks through tags for the nearest character beyond an edge, and the document list takes the answer of a check from `app.js` only for the text the file holds, without changing its entries. Every write to the status area passes one function in `app.js`. They still live in `state.js`, `proposals.js`, `actions.js`, `menu.js` and `textview.js`. The role declaration, the acceptance, the withdrawal and the work record return their edits together with a reason, and no edits with a reason means that the place to write could not be determined. The attribute setter returns the changed tag, or no tag and a reason. The placing of proposals returns a range, a reason, or nothing for a passage it cannot place, and the check of a selection returns its reason as a string. The stored status and the attribute reader of the text view return a value alone, which is empty where they find nothing or cannot read. The readers that only feed the display, the open work and the document date, stay tolerant so that a half-typed tag does not empty them. The Lezer grammar cannot confirm the end of a document type declaration with an internal subset, so libxml2 confirms it in the tests. The scanner plans and does not examine itself. Three parsers already read the document beside it, the syntax tree of the editor, the DOM parser of the browser and libxml2 in the worker, and lxml reads it in the fidelity chain. The check before a write and the check `scanners-agree` compare the result of the scanner with one of them.

In the present code `xmlscan.js`, `escape.js` and `worker-client.js` exist under `docs/core/js/lib/`, line comparison exists as `docs/core/js/diff.js`, which imports nothing, and the other modules of the table lie where its last column says.

## Editor state and positions

This section describes the target, and its last paragraph the present code.

The raw XML string is canonical, and the syntax tree of the editor is an index over it. The XML view and the text view are two presentations of one CodeMirror state. Four rules follow from the fidelity requirements:

- The changes of one operation are computed relative to one starting state and do not overlap.
- An operation is bound to the version of the document it was planned for, and a result that arrives after an edit is mapped through the changes or discarded.
- An offset from a parse of the text is never mixed with a position of the editor document. `toDocPos` and `toWritten` are the only conversion.
- A caret that follows an inserted line break is mapped through the change, so that a file with carriage returns places it correctly.

In the present code the two functions `toDocPos` and `toWritten` do not exist under these names, and each caller converts between the two kinds of position itself.

## Operations and the save path

This section describes the target, and its last paragraph the present code.

```
action or programmatic edit
   │  plan(text, operation) -> { changes, declares }               lib/operations.js, lib/header.js
   ▼
editor transaction (one undo step)
   ...
save
   │  1  nothing changed since the opened or last saved text: write nothing, say so.
   │     A document without a file is written as a new file without a record
   │  2  plan the programmatic edits (record, role, acceptance, withdrawal) on a copy
   │  3  check: encodable, still well-formed, and a parser finds every declared
   │     identifier exactly once as the identifier of an element
   │  4  check failed or a function of the edition threw: drop the edit that causes the
   │     failure, the withdrawal examined first and alone, keep the other edits and the text
   │     of the person, name the missing record, and an acceptance counts as not given
   │  5  compare the disk with the version last read, write, close, read back, compare bytes.
   │     No answer within the limit or differing bytes: the state on disk is unknown and
   │     the editor remembers the unconfirmed write
   │  6  the programmatic edits enter the editor state as one undo step, and the text
   │     that was written is the last saved text
   ▼
saved, with the state the file was saved in
```

The whole path runs inside one error handler, and a global handler shows errors and unhandled rejections in the status area. The guarded write stays a pure byte writer. There is one save path with one branch at step 4, because a second path that runs rarely stays untested. The edits enter the editor in step 6 when its text still equals the text the save was planned from, and a selection or focus change in between does not count. Until step 6 the save changes nothing in the editor, so a refused permission, a cancelled dialog, a time limit or a failed reading back leaves the text, the undo history and the remembered accepted text as they were. The editor remembers the text as accepted, and step 2 plans a withdrawal whenever the text claims the acceptance and differs from it. The withdrawal is one attribute value that the scanner places, so the scanner confirms it where the parser cannot read the text. The modification time the editor remembers after a write comes from the file object of the reading back. The check at step 3 compares no ranges: the same code would declare and apply them, so the comparison could not fail. Whether an operation writes what it should is examined in its test against an expected file.

In the present code the save path of milestone 1 is built in `app.js`, `files.js` and `state.js`, and `lib/operations.js` and `lib/header.js` do not exist. Operations are planned in `actions.js` and `state.js`.

## Edition contract

This section describes the target, and its last paragraph the present code.

`boot.js` imports `edition/edition.js`, validates its data slots against `edition.schema.json` and reports problems with slot, reason and hint before the editor starts. The composition root passes each slot to the module that needs it, so that no other module imports the edition, and workers receive their rules in the message that opens a document.

The edition folder holds a JavaScript module beside its data files, because the three editors hold small transformations beside their data: the form of an authority reference, a fallback between two fields, the joining of two addresses, the formatting of a place in the manuscript. Expressing these as data would need transformations, fallbacks and conditions in the declaration, which is a small programming language. A slot therefore takes data where data suffice and a pure function where the schema provides one.

The slots are not designed beforehand. The plan derives the SZD edition and two [trial editions](derivation.md#trial-editions), and every place where a derivation has to change a core file becomes a slot or a correction of the core. The reviews of the starting state and the [conceptual model](#conceptual-model) expect these places:

- the elements and attributes the edition chooses, so that the interface offers nothing else
- the paths of the documents
- interface texts, which are German in most modules
- the authority service, of which one is fixed in the code
- the kinds of dialog an action opens, which are branches in the composition root and become the five value editors of the core
- the image source, as identifier pattern with address template, or as the `graphic` of a surface read from a folder the person editing opens
- registers and authorities, as register files, lists in the document's header or authority services, with prefix, pattern and order of fields and the lookup switch
- the roles and the template of the editor record
- the schema set with fallback entries and the checks an acceptance requires
- what counts as open work, as text patterns and required attributes
- the text roles and the styles of the marks in the text view
- the hosts the page may reach

In the present code there is no `boot.js` and no `edition.schema.json`. `app.js` and the check worker import `source.js`, the edition inside the core, and the places listed above are code of the core.

## Workers

This section describes the target, and its last paragraph the present code.

The check worker keeps a copy of the open text, checks well-formedness after a typing pause, reads header facts and runs the patterns of the edition. The validation worker owns the libxml2 runtime and runs every entry of the schema set. Both are reached through `lib/worker-client.js`, which gives each request an identifier and a time limit, ends a worker that exceeds it and answers its pending requests as not checked. The code of an edition has no worker of its own. It runs in the page, and a pattern it supplies runs in the check worker under the time limit.

`wellformed.js` reads libxml2 for the check worker through the low-level functions of the vendored library, because the wrapper of that library turns every message into an exception and keeps neither its level nor its code. A warning then stays a warning, and a limit of the parser is recognised by its code and never by text a document can put into a message. Level and code are read from the error structure at fixed offsets, a deliberate shortcut that the unit tests of the module pin and that ends when the library exposes both. A lone surrogate and an empty text are decided before libxml2 is asked, because the parser is handed UTF-8 and would read another text than the editor holds. Under a declared version 1.1 the module decides by the productions of both recommendations what the parser, which reads by the rules of 1.0, cannot: a restricted character written raw is found before the parser runs, the line ends of 1.1 are handed over as spaces so that the lines of the editor stay, and a refused character reference is judged by its code point. The header facts come from the first `teiHeader` in the TEI namespace, in the worker and in `documentFacts` of the page alike. A worker that answers with a runtime error is replaced. The parser of the browser decides nothing that is shown. It guards one step, a save or an acceptance of a text the worker has not answered for.

The validator stands behind the interface of the validation worker (texts and a schema entry in, findings out). The vendored libxml2 compiled to WebAssembly is frozen. Upstream names RELAX NG a candidate for removal and the wrapper marks its validator as deprecated, so a replacement enters behind this interface without a change to its callers.

In the present code the validation worker takes the first schema that loads instead of running every entry, and the badge patterns of the text view run on the main thread without a time limit ([known deviations](specification.md#known-deviations-of-the-starting-state)).

## Trust boundaries

This section describes the target, and its last paragraph the present code.

| Boundary | What crosses it | Rule |
| --- | --- | --- |
| Document | A TEI file from a clone, a download or a drop | Strict opening path, one scanner, time limits in workers |
| Files beside the document | Action registry, proposal file, document index, registers | Validated against a schema, size limits, duplicate identifiers refused |
| Edition | `edition.js` and the files of the edition folder, written by a person or a coding agent | Data slots checked against the schema, problems named by slot. The code of an edition runs with the rights of the page and is not contained, and the stub that carries the policy lies in the same repository. Whoever sets up an edition answers for it |
| Network | Image service, authority service | Content Security Policy from the declared hosts, known fields only from an image description |
| Disk | The file being saved | Permission for that file, overwrite protection, reading back |
| Other pages of the same origin | Browser storage under a shared address | The core keeps no document text in browser storage in version 1.0 |

A static search of the edition folder for network calls and dynamic imports is a hint for the person who adapts. The policy of the page limits where a request can go.

In the present code the page carries no Content Security Policy, the files beside the document are read without validation and without size limits, and saving the action registry asks for permission for the whole repository folder ([known deviations](specification.md#known-deviations-of-the-starting-state)).

## Checks

The [mandatory check](specification.md#mandatory-check) is `tools/check.mjs`, built for [version 1.0](plan.md#version-10). Until then the checks of the core are the unit tests and the browser cases under `test/` and the fidelity comparison, which one job of the workflow runs. Its checks without a browser run as `node:test` cases next to the unit tests, and the fidelity chain adds an independent comparison in Python with lxml, written for the core under `tools/fidelity/` and sharing no code with the editor. The chain is bound to the core through four functions: open bytes, save bytes, apply a raw change, and return the literal text. They are no functions of the code yet. The binding `test/fidelity/bind.mjs` reaches three of them through the page in Chromium: a document opened by the address parameter, the save command, and the text of the editor state. Applying a raw change belongs to TC-FID-02 and is not bound. The save of the comparison reaches a stand-in for the file handle, and the check `fidelity-handles`, which writes through real handles of the origin private file system, does not exist yet. The browser checks are named cases with a server of their own, without the services of an edition.

## Local SZD source mapping

The local SZD source mapping belongs to the frozen application and is described in its [architecture](frozen/application-architecture.md#local-szd-source-mapping).
