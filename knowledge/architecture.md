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
status: active
created: 2026-02-05
updated: 2026-12-28
language: en
topics: ["[[Software Architecture]]", "[[TEI XML]]"]
related: [specification, data, design, testing, derivation, plan]
---

# teiCrafter Architecture

The editor core under `docs/core/` is a static browser application built around a strict separation between a genre-neutral core and per-edition configuration. Requirements stand in the [specification](specification.md). The conceptual model below defines the target for version 1.0. Where the current code differs from that target, see [known deviations](specification.md#known-deviations).

## System context and containers

```text
                         +------------------+
                         |  Scholarly user  |
                         +--------+---------+
                                  |
  ====== Trust boundary: untrusted files & network (TC-SEC-01..05) ======
                                  v
+------------------------------------------------------------------------+
| Browser page (static ES modules, no build, no runtime CDN, TC-NFR-01)  |
|                                                                        |
|  +-------------------------------+   +------------------------------+  |
|  | Main thread (docs/core/js/)   |   | Edition (docs/edition/)      |  |
|  |  boot.js -> edition-check.js  |<--|  edition.js (slots)          |  |
|  |  app.js (composition root)    |   |  actions.json, schemas,      |  |
|  |  editor.js, textview.js       |   |  registers, edition CSS      |  |
|  |  lib/xmlscan.js (one scanner) |   +------------------------------+  |
|  |  files.js, savepath.js        |        validated against            |
|  |  companions.js, viewer.js     |        edition.schema.json          |
|  +---------------+---------------+                                     |
|                  | plain data messages, timed (lib/worker-client.js)   |
|  ---- Trust boundary: isolated execution & time limits (TC-VAL-04) --- |
|                  v                                                     |
|  +-------------------------------+                                     |
|  | Web Workers (off main thread) |                                     |
|  |  check-worker.js   (libxml2   |                                     |
|  |    well-formedness, conflicts,|                                     |
|  |    references, spots)         |                                     |
|  |  validate-worker.js (RELAX NG,|                                     |
|  |    Schematron XPath 1.0)      |                                     |
|  +-------------------------------+                                     |
+------------------+----------------------------------+------------------+
                   |                                  |
  -- Trust boundary: disk (TC-SAV-05..08) --  -- Trust boundary: hosts --
                   v                                  v
+----------------------------------+  +----------------------------------+
| Local disk                       |  | Declared external hosts          |
|  File System Access API (in-place|  |  IIIF manifests & page images    |
|  with read-back) or download     |  |  Authority services (e.g. GND)   |
+----------------------------------+  +----------------------------------+
```

## Conceptual model

Each concept below is defined by what it guarantees, what the core owns and what an edition sets. The core knows no genre. An edition chooses the TEI elements and attributes its texts need, and the concepts provide the general mechanisms that serve that choice ([project](project.md#purpose-and-scope)). The code inventory behind this model stands in the [report of 2026-12-16](../reports/core-model-inventory-2026-12-16.md).

In Concept Design terms (independent of libraries or browser APIs), teiCrafter composes eight concepts through explicit synchronizations: canonical document, projection and facsimile, passage and annotation, edition contract, register and authorities, check and finding, external proposal, and working state with acceptance. Accepting a proposal or applying an annotation updates the canonical document as one undoable step and re-triggers checks, a failed required check blocks acceptance while keeping saving open, and any subsequent edit withdraws a prior acceptance on save.

```text
+--------------------+ 1    0..n +--------------------+
|      Edition       |-----------|      Register      |
| (active contract)  |           | (file / doc / API) |
+---+------------+---+           +---------+----------+
    | 1          | 1                       | 1
    | serves/    | defines                 | holds
    | configures | 0..n                    | 0..n
    | 0..n       v                         v
    |     +-------------+         +-------------------+
    |     |   Action    |         |   RegisterEntry   |
    |     | (attr rules)|         +---------+---------+
    |     +------+------+                   ^ 0..n
    |            | 0..1                     | references
    |            | matches                  | n
    v            v 0..n                     |
+---+------------+---+ 1     0..n +---------+---------+
|      Document      |------------|       Mark        |
| (canonical XML)    |            |  (element in text)|
+--+--+--+--+--+--+--+            +-------------------+
   |  |  |  |  |  |
   |  |  |  |  |  +--- 0..n --> [ Companion ] (XInclude, own XML)
   |  |  |  |  +------ 0..n --> [ ApparatusEntry ] (anchors in doc,
   |  |  |  |                     entries in doc or companion)
   |  |  |  +--------- 0..n --> [ Page / Zone ] (doc, companion, IIIF)
   |  |  +------------ 0..n --> [ Finding ] (doc or companion)
   |  +--------------- 0..n --> [ Proposal ] (external suggestion)
   +------------------ 0..n --> [ Acceptance ] (doc or division scope)

Derived XML syntax layer inside Document / Companion (not stored as DOM):
raw string -> xmlscan.js / libxml2 -> ephemeral Element, Attribute, TextNode ranges
```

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

The raw string of one TEI file as read. It is edited through one editor state and saved back unchanged outside deliberate edits. The core owns reading, state, undo history and saving, and an edition sets nothing here. Version 1.0 shows one `text` per file. When an edition needs several texts in one file, a `teiCorpus` file becomes one document with one working state in its corpus header. Where the edition declares companion roles, the document also holds the files its `xi:include` elements name by a bare file name, such as a facsimile or an apparatus. Each companion is a raw string of its own with its file name, role and line separator, held in a field of the same editor state so one undo history covers the document and its companions and one save writes them (TC-EDT-15, TC-SAV-08). The main document remains the file that carries the working state and the editor record.

### Edition

One folder beside the core whose module `edition.js` fills named slots with data or pure functions ([edition contract](#edition-contract)). The edition names the elements and attributes it uses, and the core offers nothing else. An absent slot switches its feature off, with the exceptions TC-EDN-02 names, and a slot that no edition or trial uses does not enter version 1.0 ([specification](specification.md#edition-contract)).

### Presentation and text role

A way of showing the one document, in version 1.0 the XML view and the text view. The text view hides markup and gives each element one text role, which the edition assigns by element name.

- `block` starts a new block, `break` is a line or page break, `cell` stays on the line of its row behind a visible separator that typing cannot cross, `mark` is an annotation, `hidden` is drawn as nothing and protected against removal, and an element without a role is `inline`.
- The text view shows the `text` of the document with its `front` and `back`, and the edition may narrow this to one part.
- A block takes its direction from `xml:lang` or `dir` and the Unicode bidirectional algorithm, and arrow keys move the caret visually.
- The edition sets the roles, the mark styles, which child of a `choice` is shown and whether elements are joined by their `@join` value. The hidden child of a `choice` is protected like any hidden markup.

To stay responsive on multi-megabyte documents without splitting the editor state, `textview.js` records scan checkpoints across the shown part and updates decorations incrementally per edit, rescanning only from the checkpoint before the earliest change until converging on a mapped checkpoint in the same state. `views.js` caches one text-view instance per layout for the open document, keeps inactive cached views current through `follow()` on edits, and overlaps `prepare()` with the worker well-formedness check when switching into the text view.

### Passage

A range that an action may wrap because every element inside it is complete. Empty elements, comments, processing instructions and CDATA sections count as complete, a passage holds character data, and tags of blocks, cells, page breaks and column breaks of the text view do not belong in it. A passage holding markup lies within the shown part of the text view, and one holding markup other than the line-break element is written only once the schema allows the new element around it, using the same schema check as for an element outside the registry. A boundary with only tags between it and the text snaps over the tags of an element the selection would otherwise cut, inward when such a tag stands immediately inside the boundary and outward otherwise, so several word elements selected from first to last character form one passage. Boundaries inside a character or entity reference are refused. Date parts offered by the date editor, text kept inside a resolved marker and placed proposals follow the same passage rules. Wrapping a passage keeps the document well-formed and its text unchanged. The core owns the test, and an edition may further restrict passages to named elements through the `passages` slot.

### Mark

An element in the shown part whose text role is `mark`. A mark is rediscovered from the document after every edit and has no stored identity. The core hosts the mark card, in which the attributes of every mark are read and changed. A caret inside nested marks opens the innermost mark, with navigation to enclosing marks. The edition sets which elements are marks and how they look.

### Action

An entry of the action registry that describes a kind of mark by its element name and, where needed, fixed attribute values. It serves both the marks it creates and marks already found in a file, with the most specific matching entry applying. An action wraps a passage in a new mark or sets attributes on an existing mark, writing only its own element and attributes, escaped and in registry order. The core owns the registry format, its schema check and both operations. The edition supplies the registry ([data](data.md#action-registry)). An action with `pair` writes three elements at once. `pairs.js` finds, sets, changes and removes such a pair as text and is free of the DOM, while the dialog and the card of marks serve it with one field for the second reading. What the normalised reading of the word becomes is decided in one place, `normalisedChange` in `words.js`, which typing in the text view uses as well.

### Attribute rule and value editor

The registry names the elements a project uses and, for each, the attributes it edits. What the registry leaves out, the core derives from the RELAX NG schema of the edition already loaded for validation, namely the value kind, whether one or several values are allowed, the allowed or suggested values and the English description ([value kinds from the schema](#value-kinds-from-the-schema)).

- The five kinds are `text`, `list` (a closed list, or a suggested list with free entry), `reference` (a pointer into a register), `date` (in version 1.0 `YYYY`, `YYYY-MM` and `YYYY-MM-DD`) and `number` (what `teidata.numeric` accepts). An attribute whose datatype fits none of these is edited as `text` and checked by validation.
- A kind in the registry that contradicts the schema is refused with a reason. Project-specific restrictions, such as a closed list narrower than the TEI suggestion, stay in the registry.
- A reference attribute names its registers.
- An attribute may be required, and several attributes may form a required group of which one suffices, such as `when`, `from`, `to`, `notBefore` and `notAfter` on a date.
- Every value is checked against its kind before it is written.
- The core owns the five value editors. The edition sets the rules, additional month names for the date parser, and whether an incomplete date is completed from the document date.

The schema cannot supply the choice of attributes, project-specific value lists, register bindings, labels or shortcuts, so these stay in the registry. Because TEI All allows almost every element almost everywhere, editor fields start from the registry and never from TEI All. Completion in the XML view offers the elements and attributes of the registry together with the structural elements the edition names. The machine-readable TEI Guidelines specification is not shipped.

#### Value kinds from the schema

An examination of the vendored `tei_all.rng`, the specification files of TEI P5 4.11.0 and one narrower project schema showed that RELAX NG yields the value kinds from its inlined datatypes. `anyURI` gives a reference, `date` and `gYear` a date, `decimal` and `nonNegativeInteger` a number, a choice of values a list, and a choice of values beside a datatype a suggested list. Inheritance through attribute classes is resolved in the schema. Datatypes leave open project-specific facts such as tag sets for text attributes or units outside TEI suggestions. The specification files hold German descriptions for only part of the elements and attributes, which is too sparse for interface text.

### Register

A list of entries, each with an identifier, a label and an optional kind, that a `reference` attribute may point to. Its source is a register file served with the edition, a local register file opened from the computer and updated on save, a list of `xml:id`-bearing elements in the open document, or an authority service queried only when the edition declares it and the person editing asks. The core owns search, the reference editor, new-entry forms and the register panel. Because the core reads which attributes point into a register from the action registry, the panel counts references in every form an edition writes them.

### Finding

A statement produced by a check about a place in the document, carrying a range, a message and a weight. An `error` prevents acceptance unless it comes from project rules with `blocksAcceptance: false`. A `warning` never blocks acceptance. A `work` finding marks open work where a person still has to decide something. Dangling references and faults between the files are counted apart from it, and those already present when the files were opened are accepted through a question that names them (TC-SAV-04). `faults.js` alone decides what was there, from the opened texts and with one key for each missing target that holds no file name. The core checks well-formedness, the schema set, dangling internal references (unless excluded by the edition) and marks lacking a required attribute. Pointers that `externalTargets` places in another document are grouped into one `info` finding in the status summary when those external documents are not open, or checked against their identifiers when opened as companions. The edition adds text patterns for open work and pure functions that return findings. Checks mutate nothing and run in workers under a time limit.

### Proposal

An edit suggested from outside the editor that the person editing accepts or rejects by applying one action. A proposal wraps its passage or writes a part of the text through the same function as the action menu, and is anchored by text through an offset, surrounding context or occurrence. An attribute-setting proposal is anchored by the element's `xml:id` where present, or else by text anchor and element name, and is withdrawn if the element's start tag changes. Accepting a proposal is an ordinary undoable transaction ([data](data.md#proposal-file)).

### Working state and acceptance

The working state summarises findings and the recorded status of the document, and acceptance records that a person has checked it, both in `revisionDesc`. Acceptance is allowed only when the checks required by the edition have passed (TC-VAL-03). The core computes the state and writes the edits, while the edition sets the wording of the note and the reviewer roles ([data](data.md#editor-record-and-working-state)). State applies either to the whole document or to each division when the edition configures `acceptance` (TC-SAV-09), resolved through one shared scope interface that all readers consult.

### Page and page image

A page is the stretch of the shown part from one configured page-break element (`pb` by default) to the next. Page images are resolved in a fixed precedence order, starting with an address entered by the person editing, then a IIIF manifest from `manifestFor`, and then the TEI facsimile (`facsimile/surface` tied to `pb` through `pb/@facs`, `surface/@start`, or surface order). Pages are counted by the configured page-break element in the same way as the caret, so page turning and caret following share one rule.

Local images are read only from a directory opened by the person editing (via a read-only directory file input that persists across documents), resolved by the longest matching path suffix. Ambiguous or missing images, and paths escaping the document folder with `..`, are reported. For documents from the document list, relative addresses resolve against the document URL. Where the edition declares `imageService`, the core queries it for each page image unless a local image from the opened folder takes precedence. All document-supplied URLs are untrusted, so only `http` and `https` are loaded, and object URLs for local files are revoked whenever pages are rebuilt or another source takes over.

When `facsimileZones` is enabled (TC-FAC-04), the viewer reads only the zones of the currently shown surface (filtered by optional `@type`) from the document with its companions in place and draws them as an SVG overlay on OpenSeadragon sized to the surface coordinate space so they scale and rotate with the image. Cached per surface and document text, the overlay highlights zones covered by the current selection and moves the caret on click unless several elements point to the same zone. Zone interaction never writes to the document.

### Collection

The documents an edition offers in its document list, with identifiers, titles and groups ([data](data.md#document-index)).

Where the current implementation still falls short of this model is tracked in [known deviations](specification.md#known-deviations).

## Technologies and why

The core consists of static files, namely ES modules, one stylesheet and vendored libraries, loaded directly by the browser without a build step, framework or backend (TC-NFR-01). Edition teams can change and host their editor without a toolchain, and nothing is fetched from a content delivery network at runtime.

| Technology | Use | Why |
| --- | --- | --- |
| CodeMirror 6, bundled once into `vendor/codemirror/codemirror.js` | One editor state behind the XML view and the text view, Lezer XML grammar, undo, completion | Two views on one state with one undo history (TC-EDT-01), and decorations hide markup without changing the text |
| libxml2 compiled to WebAssembly (`libxml2-wasm` 0.7.1) | Well-formedness and RELAX NG validation in workers | A real XML parser and validator in the browser without a server. Upstream marks its RELAX NG validator as deprecated, so the version is frozen behind the validation worker interface |
| TEI P5 4.11.0 `tei_all.rng` under `schemas/` | Default schema and fallback | A pinned release keeps validation reproducible |
| OpenSeadragon 5.0.1 | Facsimile viewer | Deep zoom of IIIF and local page images |
| File System Access API | Opening and saving in place with overwrite protection and read-back | The only browser interface that writes to an opened file. Available in Chromium-based browsers, and elsewhere the editor saves by download (TC-NFR-02) |
| Web Workers through `lib/worker-client.js` | Checks and validation off the main thread with a time limit | A hostile or very large document cannot freeze the page (TC-VAL-04) |

Verification uses pinned Node (`node:test`), Playwright with Chromium and Python with lxml ([testing](testing.md)). The Python fidelity comparison shares no code with the editor so a fault in the editor cannot hide inside it (TC-FID-01). Each vendored library carries its version and licence in a `NOTICE.md` beside it, and CodeMirror also documents its rebuild steps.

## Layout of the core

```
docs/                       runnable editor, served by GitHub Pages
  index.html  site/         start page of the public address, its styles and images
  editor.html               stub that loads core/js/boot.js
  core/                     the core, copied into an edition repository as a whole
    VERSION.json            version of the core
    MANIFEST.sha256         SHA-256 of every other file of core/
    edition.schema.json     single source of truth for edition slots
    shell.html              interface markup injected by boot.js
    js/
      boot.js               imports ../../edition/edition.js, checks slots, starts app.js
      app.js                composition root, the only module that reads the edition
      lib/                  scanner, escaping, letters, line ends and worker client, free of DOM
      ...                   subsystem modules and workers
    labels/en.json, de.json interface texts in English and German
    templates/tei.xml       default template for a new document
    css/  vendor/  schemas/
  edition/                  example edition (poem with lg, l and persName against TEI All)
  data/                     documents of the example edition
test/editions/              test and trial editions (including szd/ with its own tools/)
test/serve.mjs              serves docs/core/ with edition/ and data/ of any edition folder
tools/                      document index, hash manifest, structure check, edition check,
                            proposal check, core update and fidelity comparison
```

An edition repository takes `docs/core/` unchanged and supplies its own `docs/edition/` and `docs/data/`. It uses `docs/editor.html` as its `docs/index.html`, omitting the start page, and may link an edition stylesheet there. All edition paths are relative to that stub. `test/serve.mjs` composes the same tree locally with `core/` from this checkout and `edition/` and `data/` from the chosen edition folder, serving that folder's `index.html` at `/` when it loads `core/js/boot.js`, or `docs/editor.html` otherwise.

Each module under `core/js/` states its task in its head comment. The modules divide into these roles.

- Boot and composition (`boot.js`, `edition-check.js`, `slots.js`, `app.js`, `labels.js`) load and validate the edition against `edition.schema.json`, apply defaults, resolve interface texts and wire all other modules without exposing the edition directly to them.
- Editing and views manage the shared CodeMirror state, the XML view (end-tag completion, attribute folding, gutters), the text view (text roles, manuscript layout, word model, signs and texts entered with their elements), the view of counted passages, view switching, split panes and passage navigation.
- Marks, actions and registers validate the action registry against the RELAX NG schema, handle passage checks, mark creation and editing, the five value editors, date parsing, structural text parts, register search and updates, authority lookups (`authority.js` for the request and its failures, `authoritysearch.js` for the search of an entry), the proposals from earlier links (`linkhistory.js`, read by the check worker once a document is open and after a pause in the work, and carried over by each edit between) and the register panel. `registerplaces.js` shows the links to an entry in all documents of a folder, `registerchange.js` plans a change of all of them, `together.js` writes several files as one step, and `unfinished.js` recognises a step the browser was closed in (TC-REG-07).
- Work across the documents of an opened folder (`folderreader.js`, `folder-worker.js`, `foldertext.js`, `foldersearch.js`, `hitlist.js`) reads each document in a worker of its own and searches it (TC-EDT-21).
- Checks and open work run well-formedness, RELAX NG validation and Schematron project rules in workers, track open work and navigate open spots.
- Files, companions and state implement the strict opening path, companion inclusion and state, the guarded save path, working state and acceptance (document or division scope), pseudonymous editor records, line diffs and TEI header reading.
- Apparatus and proposals read, create, edit and delete stand-off apparatus entries across document and companion files, and anchor, review and apply external annotation proposals. `comments.js` puts entries and notes in one list with place, words and person and holds the search, `commentfield.js` draws the field in the right pane, and `worknotes.js` keeps the notes in the work file. The list is read in a check worker of its own, so a running validation does not delay it, and its positions follow the edits made meanwhile. `docsync.js` records what the copy of the document in a worker lacks and reads the comments in it.
- Working together (`merge.js`, `workfile.js`, `store.js`, `gitlab.js`, `github.js`, `folderstore.js`, `draft.js`, `handin.js`) merges the work of several persons, stores it and keeps drafts. `worknotes.js` uses `workfile.js` for the open notes of the comment field, and through it `merge.js`. No module of the interface uses the others ([working together](#working-together)).
- Documents, facsimile and the interface shell load served or folder-based document lists, create new documents from templates or plain text, drive the IIIF and local facsimile viewer with zone overlays, page navigation and the sheet of image regions, and provide status reporting, tooltips, shortcuts, the menus of the bars (`menus.js`), the contents of the right pane (`columns.js`) and dialogs.

## Edition contract

`boot.js` imports `edition/edition.js` and validates its default export against [`docs/core/edition.schema.json`](../docs/core/edition.schema.json) before the editor starts. On failure, the editor refuses to start and reports the slot, reason and the English description from `edition.schema.json` as a hint. On success, absent slots receive core defaults and `app.js` distributes only the values each module needs. No other module and no worker imports the edition or `slots.js`, enforced by `tools/check-structure.mjs`. Workers receive edition rules as plain data in messages, and edition functions receive any required core helpers as arguments.

An absent slot switches its feature off, except `otherElements` and `newDocument`, which default to on unless set to `false`, and `xmlView.completeEndTags`, which stays on unless set to `false` (TC-EDN-02). A slot takes data where data suffice and a pure function (marked `x-function` in the schema) where a transformation is needed. Edition code runs with the rights of the page, so the edition author answers for it (TC-EDN-05).

[`docs/core/edition.schema.json`](../docs/core/edition.schema.json) is the single source of truth for every slot's shape, default and option semantics. By concern, the slots fall into seven groups.

- Identity and interface use `name` (required), `product`, `storageKey`, `language`, `labels`, `footer` and `readingVersion`.
- Documents and navigation use `documents`, `collections`, `titleParts`, `folder`, `newDocument`, `goTo`, `companions` and `attached`.
- Presentation and editing use `textView`, `xmlView`, `words`, `passages`, `numbering`, `writtenForm`, `insertions` and `elements`.
- Marks, registers and apparatus use `actions`, `otherElements`, `registers`, `authorities`, `searchText`, `documentDate`, `dateWords` and `apparatus`.
- Validation and open work use `schemas`, `projectRules`, `openWork` and `externalTargets`.
- Saving, review and provenance use `editorRecord`, `acceptance` and `review`.
- Facsimile and page images use `manifestFor`, `imageService`, `facsimileZones` and `pageNavigation`.

Several architectural invariants accompany these slots.

- Boot-time validation extends beyond JSON types, because `projectRules` is parsed against the supported Schematron subset and checked for declared phases before startup, and `newDocument` templates are checked so every placeholder matches a declared field.
- `language` and `labels` are resolved before the shell markup is injected and passed to workers as data, while errors occurring before the edition loads remain English.
- In `textView`, line numbers are point widgets rather than hidden ranges so caret movement and drawn-text guards pass over them unaffected, and each drawn mark carries `data-el` and `data-action` attributes for edition stylesheets.
- Under `words.reserved`, the reserved-indices file is read as a side file (fetched from the document's folder on the site, read beside it in an opened folder, or taken from co-selected or dropped files) and validated at the boundary before reaching `newId`. A missing or invalid file passes `null` with the reason.

Allowed network hosts (TC-SEC-01) are not yet a slot. Local page images need no slot because the document names them.

## Library layer

`core/js/lib/` holds modules free of the DOM. All but `worker-client.js`, which takes its messages from `labels.js`, import nothing, so other editors can copy them unchanged at a named commit.

- `xmlscan.js` is the single tokenizer for tags, comments, CDATA sections, processing instructions and the document type declaration with its internal subset, without regular expressions over markup. It reads tag attributes, locates elements by path, applies single-attribute point changes and delimits character references under XML 1.0 (fifth edition) name rules. At the first construct it cannot read, it stops and returns the offset and reason.
- `escape.js` escapes inserted text and attribute values, decodes written values and detects characters XML forbids.
- `letters.js` applies a table of letters of the edition, for the proposed reading of a word and for the reading that follows a pair. `lineends.js` gives a worker the line breaks the editor counts.
- `worker-client.js` assigns each worker request an identifier and a time limit, terminates a worker that exceeds the limit and resolves pending requests as not checked.

Every reader that decides where the editor writes calls `xmlscan.js`, because independent readers can disagree on element boundaries and let a comment or attribute value redirect an edit (TC-SEC-02). This covers role declarations, attribute writes, stored status, division records, acceptance, withdrawal, work records, proposal placement, selection checks, the apparatus and the text view. The text view admits an explicit list of user events, verifies each change by comparing the drawn text before and after, and routes typing, pasting and deletion keys through one caret-rest rule so no key invents its own rule for hidden markup. A caller that cannot determine its target writes nothing and surfaces the reason. Display-only readers such as open work and document date remain tolerant so a half-typed tag does not blank them. The scanner does not validate itself. Pre-write checks and unit tests compare it against a parser.

The target architecture adds `bytes.js` (decoding, encoding, guarded write), `diff.js`, `header.js` (working state and acceptance planning), `pages.js` and `operations.js` to `lib/`, backed by a structure check keeping `lib/` free of DOM, vendor and interface text. Currently that code resides in `files.js`, `diff.js`, `state.js`, `tei.js` and `actions.js`, and `tools/check-structure.mjs` does not yet enforce `lib/` purity.

## Editor state and positions

The raw XML string is canonical, and the editor syntax tree is an index over it. Four rules follow from the fidelity requirements.

- The changes of one operation are computed relative to one starting state and do not overlap.
- An operation is bound to the document version it was planned for, and a result arriving after an edit is mapped through the changes or discarded.
- A parser offset in the text is never mixed with a CodeMirror editor position, because CodeMirror counts CRLF as one position so the two diverge in files with carriage returns.
- Text leaves the editor through `state.sliceDoc()` and never through `doc.toString()`, which normalises line endings to LF.

Both coordinate systems count UTF-16 code units of the decoded string, not byte offsets. Decoding and encoding bytes happen only at the file boundary. Currently each caller converts between parser offsets and editor positions itself, and the target centralises this in one conversion pair.

For [facsimile navigation](specification.md#tc-fac-04-facsimile-page-zones), `zones.js` distinguishes a page prefix before the first line break from a line whose pointers yield no zone. The latter clears the previous line even when written with a separate closing tag. In reverse, the scanner looks for character data only up to the next line break. The controller keeps line feedback separate from image loading and discards both mapping and feedback on document change.

`manuscript.js` bounds the shown part of a document and counts its pages, columns and lines. The text view draws its dividers and line numbers from it and the check worker names the places of findings from it, so both give the same label. It uses neither the DOM nor CodeMirror, because a worker loads it. `pagenavigation.js` moves the caret and the image to a page or column and keeps the place in the hash of the address (TC-FAC-05). It never writes to the document.

`attached.js` reads the attached document of the slot `attached` into entries, plans every edit of it as the smallest replacement and finds the words of a passage, without DOM or CodeMirror. `imagesheet.js` is the sheet that shows and edits an entry (TC-FAC-06). The text of the file lies in the editor state beside the companions, so its edits stand in the one undo history. `files.js` keeps its record among the data files, which stay open when another document opens, and puts its text into the fresh state of that document. The undo history starts anew there.

`insert.js` writes a text together with the elements of its form (`insertForm`), decides what a typed text means (`readTyped`) and finds the range that goes when a sign is deleted (`withoutSign`). `exchange.js` marks two words as exchanged and finds the pair again, and `numeral.js` reads a Roman numeral. All three are free of the DOM and of CodeMirror. `textview.js` calls them in its edit filter before the word commands, and `palette.js` draws the choice as a popover.

CodeMirror reports typing over a selection as the smallest difference between the drawn texts, which leaves out letters that the typed text shares with the selected one. The guard of the text view therefore restores the typed text from the selection and the reported change before it plans the edit. An input method composes in the text node of the selection, so at the start of a composition over a whole word the letters of the word are selected in place of its element.

Several hot paths avoid whole-document string copies and linear scans on every edit, scroll or caret move.

- Page-break start offsets are maintained incrementally in a CodeMirror `StateField` (`pageStarts`, `mapPageStarts` and `pageIndexAt` in `tei.js` and `editor.js`) for logarithmic page lookups using `textView.pageBreak`, while `caretStart()` places the initial caret inside the configured `textView.root` and `textView.pageBreak`.
- Dirty tracking, acceptance baselines and check-result currency compare immutable CodeMirror `Text` references through the symmetrically WeakMap-memoized `sameDoc()` helper (`ui.js`) over `Text.eq()` across `files.js`, `acceptance.js`, `checks.js`, `docs.js`, `views.js`, `editor.js` and `app.js`.
- Word-model operations and the line about the word (`words.js`, `wordfield.js`) read bounded local windows around the edit, caret or selection (`unitAround`, `unitsAround`, `emptyWordAt`, `lineAtIn`, `lineSpanIn`, `windowedSettle`, `windowedSplit`, `windowedJoin`, `windowedRemove`, `readWordAttributeIn`).
- `wordproposal.js` notes the words an edit changes from the document before and after it, bounded in number and range, and makes the proposed value in that line only for the word at the caret.
- XML attribute folding (`folds.js`), stand-off apparatus caches (`apparatusfiles.js`) and TEI facsimile dirty tracking (`facsimile.js`) probe short local windows first and expand to wider limits (`REACH` or 4 KB) only for multi-kilobyte tags or wide containers, sharing `openTagAt`, `startsTagName` and `QUIET_DELIMITERS` in `lib/xmlscan.js`.

Companions live in a state field of the main editor state, each as a CodeMirror `Text` keeping its own line separator. Companion edits are dispatched as invertible state effects in that companion's positions so the main document's undo history tracks them, keyed by a stable companion key that survives renames. The companion view is a second editor view without its own history whose transactions become such effects and which coalesces consecutive keystrokes within the history delay into one undo step. Text leaves a companion only through a helper that preserves its own line separator. Validation, checks and project rules read the document with its companions composed in place and map findings back to each companion's file and line. A cross-file check (`includes.js`, its findings kept over quiet edits by `crossfiles.js`) inspects the separate files for problems that in-place composition hides, namely duplicate includes, identifiers declared in two files and companion pointers targeting nothing in any file. The identifiers the companions point to are kept per companion text, so that an edit of a word in the text view can name the file that refers to it.

## Operations and the save path

An action or programmatic edit is planned on the text together with the identifiers it declares and enters the editor as one undoable transaction. Opening and saving pass through two guarded runtime paths.

```text
STRICT OPENING PATH (files.js, includes.js, companions.js | TC-FID-03/05)
-------------------------------------------------------------------------
[Picker | List | ?doc= | Drop]
  |-> dialog open or save running (drop) --------> REFUSE with reason
  v
Decode & guard (files.js | TC-FID-03, TC-FID-05)
  |-> non-UTF-8, NUL byte, lone surrogate, HTML -> REFUSE before editing
  v
Bind companions & reserved indices (includes.js, companions.js | TC-EDT-15/18)
  |-> missing/unknown companion or bad JSON -----> REPORT (keep main doc)
  v
One EditorState (XML + Text, one undo history | TC-EDT-01)
  |-> check-worker.js (TC-VAL-01, TC-VAL-04) ----> well-formedness & spots
                                                   (timeout -> not checked)

GUARDED SAVE PATH (files.js, savepath.js | TC-FID-01, TC-SAV-01..08)
-------------------------------------------------------------------------
[Save] -> compare all files with the state last read or saved
  |-> all unchanged (existing handle) -----------> WRITE NOTHING, say so
  v
Settle every target before writing (files.js | TC-SAV-06, TC-SAV-08)
  |-> first save, source changed since opening --> ASK before the save dialog
  |-> permission refused / disk changed & cancel -> WRITE NOTHING
  v
Plan & check programmatic edits on a copy (savepath.js | TC-SAV-03/04)
  |-> edit fails encodability, well-formedness, or single-ID parser check
  |     -> DROP only failing edit, name missing record, keep user text
  v
Write in order: register, attached file -> companions -> main (TC-SAV-05/08)
  |-> second disk check per file + write + close + read-back byte match
  |-> fail after earlier file succeeded ---------> REPORT written & failed
  |-> timeout or read-back mismatch -------------> STATE UNKNOWN (next save
  |                                                must ask confirmation)
  |-> no File System Access API -----------------> browser download (stays
  |                                                marked unsaved)
  v
Apply planned edits to EditorState as one undo step (if text unchanged)
  -> update last-saved snapshots, report saved state
```

A local register file opened from the computer or from the top of an opened document folder stays open across document switches and writes in its own location even when the document is saved as new files. A register change alone does not count as a document change, adds no editor record and triggers no unsaved-document prompt. Saving a document without a file handle, or saving a document with companions as new files, reuses the same settled save path after the user chooses a new document name in the editor dialog and a target folder via a separate click, deriving companion names from the new name and switching the active document only after every file is written.

The entire save path runs inside one error handler, and a global handler surfaces unexpected errors and unhandled rejections in the status area. Until the final step succeeds, saving leaves the editor text, undo history and remembered accepted state untouched. Pre-write checks verify programmatic edits through an independent parser rather than comparing ranges declared by the same code, and operation accuracy is verified against expected files in tests ([specification](specification.md#operations)).

## Working together

Several persons work on one document without a server of their own. The files lie in a Git repository, the editor reads and writes them over the REST interface of the server, and the merge runs in the browser (TC-COL-01 to TC-COL-05).

```
own texts --save--> draft (IndexedDB) ----+
                                          v
newest state <--read-- store --> merge with the state fetched --> stop: places, both versions
                         ^                |
                         +---one commit---+--> done: texts, notices
```

GitLab is the target for a team that has an account there, since a page can sign in without a secret. GitHub serves trials, because it offers a page no such sign-in and a person has to type a key limited to one repository. The folder serves trials without a server. All three have the same functions, so nothing else depends on the choice.

Whether a write arrived is read from the history and never guessed. Below its message every commit carries one line, `teiCrafter-Hand-In:`, with the draft it came from, the checksum of the own texts, the commit it was made for and the files that belong to it. Before each attempt `handIn` reads the commits since the fetched state. A repeat after a lost answer finds its own hand-in there and leaves what others did to it since. A commit that lies on another state than the one it was made for has overwritten what came between, and the next person who hands in repairs it in all its files, whoever left it so and whatever document that person works on. The search therefore does not begin at the fetched state. It goes back to the newest hand-in that lies on the commit it was made for, because that one already looked at everything before it. Where no hand-in exists yet it reads the whole history of the branch, page by page. Who only opens the document sees the damage until somebody hands in.

Where later work keeps an overwritten state from being brought back, or a state is gone from the server, every hand-in ends in the error `overtaken` with the commit that holds the work. A person who has looked at that commit goes on with the decision `latest` for the key `overtaken|` followed by the commit. The hand-in made with it ends the question for everybody. A repair can also stop at places of a document the person does not have open, and the stop names the file. Nothing else on the server is needed for this. The line and the order of the commits must therefore stay, so the branch is not rebased or squashed while drafts are open.

What a person types while a hand-in runs is kept. The editor stays open, and the draft keeps its base and its identifier. When the answer is there, `carryOn` puts what was typed since on top of the new state, also in words that got another identifier. What was typed since under the very identifier the hand-in gave to something else gets a free one first, together with everything that points to it. The result replaces the texts in the editor and becomes the draft on the new state. Where it stops, the draft stays as it was until the person has decided.

The folder has no server that decides between two writers, so a lock file does. It is renewed while its owner works and looked at again before each file is replaced. A computer that falls asleep between that look and the replacement, and stays asleep until the lock counts as abandoned, can still put an older text into the working file. The history then holds both states, and the difference becomes a state of its own that a person can see.

The merge works on markup and words read by the one scanner, not on lines and not on positions mapped through editor changes. Lines were rejected because an unrelated change on a line would stop and a change of the same word on two lines would not. Mapped positions were rejected because they know nothing of words, comments and identifiers. The merge never chooses between two versions.

The modules are not connected to the interface, apart from the work file for open notes. The faults to be corrected first stand in the [journal](journal.md#open). These are the functions the interface is to call.

| Function | For |
| --- | --- |
| `createSignIn({ address, client, redirect, session })` with `start`, `finish`, `token`, `signedIn`, `end` | The sign-in button with GitLab |
| `createKey({ session, name, place })` with `set`, `clear`, `token` | The field for a key of GitHub. `place` names server, repository and edition, and a key stored for another place is not used |
| `createGitLabStore({ address, project, branch, access })`, `createGitHubStore({ repository, branch, access })`, `createFolderStore({ folder, person })` | A store with `read(paths, commit)`, `history(from, to)`, `back(commit, enough)`, `write({ expected, files, message })` and `person()` |
| `createDrafts({ storageKey, person, place })` with `hold`, `load`, `save`, `remove`, `list`, and `createAutosave({ save, failed })` | The draft while a person works. `save` and `load` give its `id`, which `handIn` takes as `draft` |
| `handIn({ store, base, files, document, workPath, person, draft, message, slots, decisions, merge })` | The button that hands in. `draft` is the same in every attempt. `done: true` gives the new state and notices. `done: false` gives the stops with the newest state, and the call is repeated with a decision per `key` |
| `carryOn({ document, workPath, sent, now, state, renamed, slots, decisions })` | What was typed while the hand-in ran, on top of its result |
| `stopText`, `noticeText`, `problemText` | The sentence for a stop, a notice and an answer of the store |
| `readWork`, `writeWork`, `takeSection`, `passSection`, `sectionSpans`, `sectionAt` | Sections and notes |
| `contentOf`, `checksumOf`, `sortFaults`, `addCheck`, `checkState`, `changesSince` | Checks by a second person |

`base` is the state as fetched, with every file the call may change, and `files` holds the own texts. After `done: true` the texts of the result replace those in the editor, since they hold the changes of the others and new identifiers. The numbering of new words should not give out a number the fetched state held, even after its word is gone. `merge` takes a function that runs `mergeState` in a worker, which a document of several megabytes needs to keep the page responsive.

## Workers

`check-worker.js` and `checks.js` maintain a persistent worker copy of the open document through a versioned delta protocol (`open`, `edit`, `check`, `spots`, `places`, `links`), sending only composed `ChangeSet` deltas after edits instead of reposting the full text. The check worker runs Git conflict-marker scanning, libxml2 well-formedness and header reading, acceptance-scope status and TEI reference scanning off the main thread. It sends the verdict that a text is well-formed as a first part of its answer, before status and references are read, because the switch between the views needs that verdict alone. A text that is not well-formed gets no first part. On the request `places` it answers for all findings of a text in one pass with their page, column and line, computed by `manuscript.js` (TC-VAL-08). A second worker instance evaluates open-work patterns and spawns only when open-work detectors exist. `validate-worker.js` owns the libxml2 WebAssembly RELAX NG runtime. All workers communicate through `lib/worker-client.js`.

`folder-worker.js` serves the questions about all documents of an opened folder. It keeps an index of each document with a stamp of the state it was read in, so the page sends only a file handle's `File`, and the text of the open document only after it changed. It is separate from the check worker, so a search never delays the checks. Links come from the same reader as the proposals from earlier links (`linkhistory.js`), so there is no second index of links.

Edition project rules run in dedicated validation-worker instances, one for the automatic phase and one for the on-request dialog, each under its own time limit so a timed-out rule run never discards the compiled RELAX NG schema and a dialog run never delays or supersedes the automatic phase. Closing the dialog cancels its worker request. Schematron rules are evaluated directly with libxml2's XPath 1.0 without XSLT compilation (TC-VAL-02), restricted to an allow-list of Schematron elements and attributes. Because libxml2 XPath takes no variables, scalar `let` values are substituted as literals and node-set `let` bindings are refused, and unreadable expressions are reported by expression text. First-match rule selection within a pattern reads the libxml2 node identity directly from the vendored wrapper, a deliberate shortcut pinned by unit tests. Automatic project rules run after schema validation succeeds without findings, and both automatic and on-request runs evaluate the document with its companions in place.

Well-formedness (`wellformed.js`) calls low-level libxml2 functions because the wrapper converts every diagnostic into an exception and discards level and error code. `wellformed.js`, `relaxng.js` and `schematron.js` parse documents with `XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS` (and `validate-worker.js` compiles schemas with `XML_PARSE_NONET | XML_PARSE_HUGE`), disabling network fetches, lifting nesting depth and token size limits, keeping the line of a parser message accurate past 65,535, and letting duplicate or non-NCName `xml:id` values pass well-formedness so schema validation reports them. Level and code are read from the error structure at fixed offsets, a deliberate shortcut pinned by unit tests until the library exposes them. Parser limits are recognised strictly by error code, never by message text that a document could spoof. Lone surrogates and empty text are caught before calling libxml2. Under a declared XML 1.1, the core evaluates the 1.1 character and line-end rules that libxml2's 1.0 parser lacks (TC-VAL-01), using a second pass with equal-length placeholder characters to isolate 1.0-only rejections. Entity expansion is deliberately omitted, so a failed XML 1.1 check on a document declaring entities reports as not checked. The browser's native XML parser never produces displayed diagnostics and acts only as a guard when saving or accepting before the worker has answered.

A finding of the schema or of the project rules belongs to a node of the parsed tree, whose line libxml2 keeps in 16 bits. From line 65,535 on every node carries that number, and only a text node keeps its true line beside it under `XML_PARSE_BIG_LINES`. The error message of libxml2 then takes the line of a neighbouring text node, which can be a later one. `nodelines.js` therefore answers for every node (TC-VAL-09). Below the limit it returns the stored line. Beyond it, it walks tree and text once side by side, since elements, comments, CDATA sections and processing instructions stand in both in the same order, and compares the kind of each. Any disagreement leaves all lines beyond the limit unknown. The walk runs only when a finding beyond the limit asks for it. `relaxng.js` collects the errors of the validation itself, because the wrapper drops the node an error belongs to.

Currently the validation worker runs only the first schema that loads, and text-view badge patterns run on the main thread without a time limit ([known deviations](specification.md#known-deviations)).

## Trust boundaries

| Boundary | What crosses it | Rule |
| --- | --- | --- |
| Document | A TEI file from a clone, a download or a drop | One strict opening path, one scanner, time limits in workers |
| Files beside the document | Action registry, proposal file, document index, registers, reserved word indices | Validated at the boundary, with size limits and duplicate identifiers refused |
| Edition | `edition.js` and the files of its folder | Slots checked against `edition.schema.json`. Its code runs with the rights of the page and is not contained |
| Work file beside the document | Open notes and the words comments were written for | Read by `workfile.js`, left as it is when it cannot be read or comes from a newer version, and merged record by record with the state on disk before each write |
| Network | Image service, authority service | Content Security Policy from the hosts the edition declares, known fields only from an image description. An authority is asked through `authority.js` at its declared host only, after a click, and a hit without a name or with an identifier of another form is not shown |
| Disk | Files being saved (document, companions, register file, attached file), the work file after a change of a note, and all files a register change concerns | Permission per file or for an opened document folder (TC-SEC-04), none for a folder a program gives through `folder.open`, which guards its files itself, overwrite protection, read-back verification |
| Other pages of the same origin | Browser storage | In `localStorage` under the edition's `storageKey` the names of the files a document opened without a handle was saved in and a checksum of the last state (TC-SAV-06), the display choices (view, layout, width of the panes, content of the right column, sheet of image regions, zones shown), the code of the editor, the name of the writer of comments, which can be a real name, the signs used last, and the marks of the latest register changes that were started and not finished, with the names of the entry, the file names and checksums (`unfinished.js`). In `sessionStorage` that a person declined to give a code. Document text only as the draft of a document handed in to a store, in IndexedDB under the same key, until the caller removes it after handing in (TC-COL-04) |

The interface does not use the draft yet, so it stores no document text. A program that gives the folder through `folder.open` receives the text of the document and the unfinished work and answers for where it keeps them. What it is told and gives back stands in `folderwork.js`. The draft is allowed because work that is handed in at the end of a sitting would otherwise be lost in a crash. Every page of the same address and everybody with the browser profile can read a draft, so an edition with unpublished texts needs an address of its own.

Currently the page carries no Content Security Policy, side files other than reserved indices and local registers lack boundary validation and size limits, and saving the action registry requests permission for a whole repository folder ([known deviations](specification.md#known-deviations)). Once a Content Security Policy is added, edition stylesheets must be linked files from the same origin rather than `data:` URLs or inline styles.

## Changing the core

Changes to the core are made in this repository and reach editions as a fresh copy of `docs/core/`. The workflow from failing test to fresh-reader review stands in [AGENTS.md](../AGENTS.md#work-package-procedure). These rules bind every code change.

- No file under `docs/core/` names an edition, holding or project-specific service. A need arising in one edition either becomes a general slot or stays in that edition ([feedback into the core](derivation.md#feedback-into-the-core)).
- A new slot is added to `edition.schema.json` with a description, given a default that switches its feature off (except the slots TC-EDN-02 names), and read only in `app.js`. Workers receive what they need as data.
- Every new slot is exercised in the SZD test edition (`test/editions/szd/edition/edition.js`) or a trial edition, with a browser test verifying both its effect and its absence when omitted ([specification](specification.md#edition-contract)).
- Any code reading text to decide where the editor writes goes through `lib/xmlscan.js`.
- After a core change, `node tools/core-manifest.mjs --write` updates `MANIFEST.sha256`, and the checks of [testing](testing.md) run.
- Changes to `edition.schema.json` or to slot semantics alter the edition contract and are listed separately in the changelog.
- Vendored libraries are replaced from their published packages, with version and source recorded in their `NOTICE.md` (TC-SEC-05).
