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
related: [specification, data, design, testing, derivation, views]
---

# teiCrafter Architecture

This document describes the architecture of the editor core, whose requirements stand in the [specification](specification.md). The first part is the target that the [plan](plan.md) builds from the starting state under [`core/`](../core/README.md). The sections from [Frozen application under `docs/`](#frozen-application-under-docs) onward describe the application that the core replaces and stay until its removal is decided.

## Layout of the core

```
core/                       copied into an edition repository as a whole, never changed there
  VERSION.json              core version and the commit it was built from
  MANIFEST.sha256           hash of every core and vendored file
  edition.schema.json       schema of the data slots of an edition
  CHANGES.md                changes per version
  js/
    boot.js                 loads the edition, checks its slots, starts the composition root
    app.js                  composition root: the only module that reads the edition
    lib/                    library layer, free of DOM, edition and vendor imports
    ...                     interface modules
  default-edition/          TEI All, no actions, no registers, no network service
  tools/check.mjs           the mandatory check and the check of an edition folder
  vendor/                   CodeMirror, OpenSeadragon, libxml2-wasm with version and licence
edition/                    the only place of adaptation
  edition.js                module that fills the named slots: schema set, acceptance, facsimile,
                            registers, authorities, roles, open work, text view, hosts
  actions.json  labels.json  registers and data of the edition
index.html                  stub that carries the Content Security Policy and loads core/js/boot.js
```

The starting state has none of this yet. The import lies under `core/docs/`, the edition is the module `source.js` inside the core, and `index.html` belongs to the edition. `app.js` imports the edition, and the check worker imports it for the detectors of open spots, where the target passes the rules in a message. The boundary therefore exists in the import graph of the page and is missing in the folders and in the worker. Flattening `core/docs/js` to `core/js` and moving `source.js` with the SZD data into `edition/` changes no behaviour, and a run against the SZD editor at commit `2db102b` shows that. Where the three top-level entries lie inside a repository is an [open decision](specification.md#open-decisions-of-the-core).

A changed core file turns the check of the hash list red. That is intended: a correction is made in this repository and reaches an edition as a new copy of the core. No update tool and no contract number exist beside the version, because the history of this repository already records what changed between two versions.

## Library layer

`core/js/lib/` holds what works on text and bytes alone. A structure check enforces its rule: no import from outside `lib/`, no `document` or `window`, no vendored library, no interface text. The layer is written once, in this repository. An editor that is not an edition of the core, as the Wenzelsbibel editor, copies a module at a named commit and records that commit, so that the same module is not written twice.

Of the modules below, `xmlscan.js` and `escape.js` exist. The other rows are the target, and their last column names where the code lies today. Line comparison already exists as `core/docs/js/diff.js`, which imports nothing.

| Module | Task | Taken from |
| --- | --- | --- |
| `xmlscan.js` | One tokenizer without regular expressions for tags, comments, CDATA sections, processing instructions and the document type declaration with its internal subset, a sequential reader of the attributes of one tag, and helpers that find an element by its path, read or change one attribute as a point change, say why a range is not character data and delimit a character reference by the name rules of XML 1.0, fifth edition, which the tokenizer follows range by range for every name. It stops at the first construct it cannot read and returns the offset and the reason, and from there on the text counts as unread. It imports nothing, because other editors copy it unchanged | Written new in `core/docs/js/lib/` |
| `escape.js` | Escaping of inserted text and attribute values, decoding of a value as written, and the check for characters that XML forbids, which returns the place of the first | Written new in `core/docs/js/lib/` |
| `bytes.js` | Decoding and encoding without normalisation, the guarded write with the check that the text can be encoded and the reading back after the write | Wenzelsbibel `filebytes.js`, same logic as the core's `files.js` |
| `diff.js` | Line comparison and conflict markers | Either editor |
| `header.js` | Working state, acceptance, withdrawal, editor record and role declaration as planned operations | `state.js` of both editors and the role declaration of the proposal layer, moved onto `xmlscan.js` |
| `pages.js` | Page index kept through edits | Wenzelsbibel `tei.js`, made aware of comments |
| `operations.js` | Planning of named operations with their changes and the identifiers they declare | Action registry of the core |
| `worker-client.js` | One client for workers with request identifiers, time limit and replacement of a worker that hangs | Wenzelsbibel `check.js` |

Several independent readers of the same XML can disagree about where an element lies, and a comment or an attribute value in a document then redirects an edit, which TC-SEC-02 excludes. Every reader that decides where the editor writes therefore becomes a caller of `xmlscan.js`. In the present code these are the role declaration, the attribute setter, the stored status, the acceptance, the withdrawal, the work record, the placing of proposals, the check of a selection and the text view, which takes the part it shows, the offsets of its marks, its references and the check of every place it writes to from the tokens of the scanner. The text view admits an exact list of user events, and judges each change by comparing what the view draws before and after it (`drawnText`). One function decides where a caret may rest (`restPlace`), and typing, pasting and the deletion keys ask it, so that no key has a rule of its own for hidden markup. The proposal layer walks the tokens of the scanner beyond an edge, scans the text at most once per transaction and keeps what it measured with the proposals, and the document list takes the answer of a check from `app.js` only for the text the file holds, without changing its entries. Every write to the status area passes one function in `app.js`. They still live in `state.js`, `proposals.js`, `actions.js`, `menu.js` and `textview.js`. The role declaration, the acceptance, the withdrawal and the work record return their edits together with a reason, and no edits with a reason means that the place to write could not be determined. The attribute setter returns the changed tag, or no tag and a reason. The placing of proposals returns a range, a reason, or nothing for a passage it cannot place, and the check of a selection returns its reason as a string. The stored status and the attribute reader of the text view return a value alone, which is empty where they find nothing or cannot read. The readers that only feed the display, the open spots and the document date, stay tolerant so that a half-typed tag does not empty them. The Lezer grammar cannot confirm the end of a document type declaration with an internal subset, so libxml2 confirms it in the tests. The scanner plans and does not examine itself. Three parsers already read the document beside it, the syntax tree of the editor, the DOM parser of the browser and libxml2 in the worker, and lxml reads it in the fidelity chain. The check before a write and the check `scanners-agree` compare the result of the scanner with one of them.

## Editor state and positions

The raw XML string is canonical, and the syntax tree of the editor is an index over it. The XML view and the text view are two presentations of one CodeMirror state. Four rules follow from the fidelity requirements:

- The changes of one operation are computed relative to one starting state and do not overlap.
- An operation is bound to the version of the document it was planned for, and a result that arrives after an edit is mapped through the changes or discarded.
- An offset from a parse of the text is never mixed with a position of the editor document. `toDocPos` and `toWritten` are the only conversion.
- A caret that follows an inserted line break is mapped through the change, so that a file with carriage returns places it correctly.

## Operations and the save path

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

## Edition contract

`boot.js` imports `edition/edition.js`, validates its data slots against `edition.schema.json` and reports problems with slot, reason and hint before the editor starts. The composition root passes each slot to the module that needs it, so that no other module imports the edition, and workers receive their rules in the message that opens a document.

The edition folder holds a JavaScript module beside its data files, because the three editors hold small transformations beside their data: the form of an authority reference, a fallback between two fields, the joining of two addresses, the formatting of a place in the manuscript. Expressing these as data would need transformations, fallbacks and conditions in the declaration, which is a small programming language. A slot therefore takes data where data suffice and a pure function where the schema provides one.

The slots are not designed beforehand. The plan derives the SZD edition, the Hersch edition and one edition from outside, and every place where a derivation has to change a core file becomes a slot or a correction of the core. The reviews of the starting state expect these places:

- interface texts, which are German in most modules
- the authority service, of which one is fixed in the code
- the kinds of dialog an action opens, which are branches in the composition root
- the facsimile source, as identifier pattern with address template, as image folder with an order of file endings, or as the page references of the file
- registers and authorities, as prefix, pattern with capture group and order of fields, with the lookup switch
- the roles and the template of the editor record
- the schema set with fallback entries and the checks an acceptance requires
- what counts as open work
- the styles of the marks in the text view
- the hosts the page may reach

## Workers

The check worker keeps a copy of the open text, checks well-formedness after a typing pause, reads header facts and runs the patterns of the edition. The validation worker owns the libxml2 runtime and runs every entry of the schema set. Both are reached through `lib/worker-client.js`, which gives each request an identifier and a time limit, ends a worker that exceeds it and answers its pending requests as not checked. The code of an edition has no worker of its own. It runs in the page, and a pattern it supplies runs in the check worker under the time limit.

`wellformed.js` reads libxml2 for the check worker through the low-level functions of the vendored library, because the wrapper of that library turns every message into an exception and keeps neither its level nor its code. A warning then stays a warning, and a limit of the parser is recognised by its code and never by text a document can put into a message. Level and code are read from the error structure at fixed offsets, a deliberate shortcut that the unit tests of the module pin and that ends when the library exposes both. A lone surrogate and an empty text are decided before libxml2 is asked, because the parser is handed UTF-8 and would read another text than the editor holds. Under a declared version 1.1 the module decides by the productions of both recommendations what the parser, which reads by the rules of 1.0, cannot: a restricted character written raw is found before the parser runs, the line ends of 1.1 are handed over as spaces so that the lines of the editor stay, and whether only the rules of 1.0 refuse a text is decided by a second reading, in which the references that 1.1 allows are replaced by characters of the same length, and never by the wording of a message. The module expands no entity, a deliberate shortcut, so a failed reading of a document under 1.1 that declares one is reported as not checked. The header facts come from the first `teiHeader` in the TEI namespace, in the worker and in `documentFacts` of the page alike. A worker that answers with a runtime error is replaced. The parser of the browser decides nothing that is shown. It guards one step, a save or an acceptance of a text the worker has not answered for.

The validator stands behind the interface of the validation worker (texts and a schema entry in, findings out). The vendored libxml2 compiled to WebAssembly is frozen. Upstream names RELAX NG a candidate for removal and the wrapper marks its validator as deprecated, so a replacement enters behind this interface without a change to its callers.

## Trust boundaries

| Boundary | What crosses it | Rule |
| --- | --- | --- |
| Document | A TEI file from a clone, a download or a drop | Strict opening path, one scanner, time limits in workers |
| Files beside the document | Action registry, proposal file, document index, registers | Validated against a schema, size limits, duplicate identifiers refused |
| Edition | `edition.js` and the files of the edition folder, written by a person or a coding agent | Data slots checked against the schema, problems named by slot. The code of an edition runs with the rights of the page and is not contained, and the stub that carries the policy lies in the same repository. Whoever sets up an edition answers for it |
| Network | Image service, authority service | Content Security Policy from the declared hosts, known fields only from an image description |
| Disk | The file being saved | Permission for that file, overwrite protection, reading back |
| Other pages of the same origin | Browser storage under a shared address | The core keeps no document text in browser storage in version 1.0 |

A static search of the edition folder for network calls and dynamic imports is a hint for the person who adapts. The policy of the page limits where a request can go.

## Checks

The [mandatory check](specification.md#mandatory-check) is `core/tools/check.mjs`, which package C2.8 of the [plan](plan.md#milestone-2-edition-boundary-found-by-derivation) builds. Until then the checks of the core are the unit tests and the browser cases under `core/test/` and the fidelity comparison, which one job of the workflow runs. Its checks without a browser run as `node:test` cases next to the unit tests, and the fidelity chain adds an independent comparison in Python with lxml, written for the core under `core/tools/fidelity/` and sharing no code with the editor. The chain is bound to the core through four functions: open bytes, save bytes, apply a raw change, and return the literal text. They are no functions of the code yet. The binding `core/test/fidelity/bind.mjs` reaches three of them through the page in Chromium: a document opened by the address parameter, the save command, and the text of the editor state. Applying a raw change belongs to TC-FID-02 and is not bound. The save of the comparison reaches a stand-in for the file handle, and the check `fidelity-handles`, which writes through real handles of the origin private file system, does not exist yet. The browser checks are named cases with a server of their own, without the services of an edition.

## Order of the refactoring

1. The reproduced defects that can change a document, each with a regression test that failed before the correction. The scanner of the library layer is written here, because the role declaration and the attribute setter need it.
2. The checks of the core in the workflow of the repository, and the fidelity chain over a first corpus.
3. The flattening of the import and the move of the SZD edition into `edition/`, without a change of behaviour, shown by the run against the SZD editor.
4. The derivations of the Hersch edition and of an edition from outside, with a register of every place that needed a change of the core.
5. The slots, the English labels and the remaining modules of the library layer, in the order the register gives.

## Frozen application under `docs/`

The sections below describe the application published under `docs/`, which stays unchanged until version 1.0 of the core replaces it at the public address, except the section on the paused library under `src/`.

## Application and canonical state

teiCrafter is a static browser application with ES modules in `docs/` and a Vite build in `dist/`. Document interpretation, editing, validation and serialization run locally. Optional image, authority and model services enter through explicit integration boundaries. [Integration](integration.md) owns deployment and external-service contracts; [data](data.md) owns serialized formats.

The complete XML source is canonical. `tei-document.js` retains that string and parses a namespace-aware tree with exact element, attribute and text offsets. TEI queries require the TEI namespace URI. Mutations splice source ranges and reparse the result without normalizing unrelated XML.

```text
canonical XML string
  -> namespace-aware offset tree
  -> document inventory
  -> Source Profile and Navigation Model
  -> reading, metadata, annotation and project views
  -> exact mutation
  -> new canonical XML string
```

`EditorSession` owns document identity, revision, history and dirty savepoint. A changed document enters through its mutation boundary; Undo and Redo restore canonical source through inverse patches. Byte-identical reprojection preserves revision, history and dirty state. Read-only mode rejects mutations and history changes while retaining navigation and inspection.

`editor-app.js` composes the session and controllers. `reading-view.js` renders source-backed cells and handles reading navigation; `inline-editor.js` supplies text and dual-reading controls; `annotation-ui.js` collects selections and dispatches annotations. Internal imports use one module URL per file so shared state has one instance.

## Source-first library under `src/`

`src/` is a tested core library beside the published application in `docs/`. The rebuild that would give it an application shell is paused ([plan](plan-frozen-application.md#rebuild-phase)), so no page loads these modules, and their tests and type check keep them correct for a later shell. The layers depend downward only, so every layer stays testable without the ones above it.

| Layer | Path | Content |
| --- | --- | --- |
| Core | `src/core/` | DOM-free JavaScript, Node-testable. The unchanged exact-source modules `tei-document.js` and `file-encoding.js`, `line-offsets.js` for line-separator arithmetic, `format.js` for formatting one element without touching mixed content, `plaintext-to-tei.js` for the deterministic starter, `proposal.js` for the proposal shape and its splice, `proposal-fixture.js` as an offline demo producer, `well-formed.ts` as the browser-parser check with the error description stripped of each browser's framing, `outline.ts` for the navigation units of a document (header parts, text structure, divisions and pages) as raw ranges with source labels, `element-facts.ts` for the entity class of an element and a one-line summary of its content |
| Editor | `src/editor/` | CodeMirror 6 extensions. `xml-editor.ts` holds the shared configuration, including the token-based selection theme, the XML language without automatic closing tags (F.5) and a line-wrapping compartment that is off unless a view asks for it, `hanging-indent.ts` hangs wrapped continuation lines under their own line's content, `offsets.ts` translates editor positions to raw offsets, `structural-fold.ts` folds by element with a default-collapsed list and summarising placeholders, `element-path.ts` derives the breadcrumb, `markup-levels.ts` offers the source and reading levels |
| Validation | `src/validate/` | RelaxNG and XSD through libxml2-wasm in a module worker with a compiled-schema cache and line-bearing diagnostics. Schematron is not supported |
| Files | `src/io/` | Open, drop and save behind the File System Access capability check with file input and download as fallback, external-change refusal, recent handles |
| Model proposals | `src/llm/` | The provider adapter boundary with memory-only keys, `proposeEdit` with a delimited answer format and a fragment check, and an offline fixture provider |
| Tokens | `src/ui/tokens.css` | The design token sheet |

Runtime assets that are served unbundled (schemas, the libxml2-wasm runtime, the TEI Guidelines subset, samples, brand assets) live in `public/`. Identical copies stay under `docs/`, which the published application uses ([deployment](integration.md#browser-files-and-deployment)). The surfaces built on these layers, a source level and a hidden-markup text level on one `EditorState` with focus by folding, are described in [views](views.md).

The code editor counts a CRLF line break as one position and joins lines with LF, while the core addresses raw string offsets. Every splice, fold, diagnostic and proposal therefore passes through `offsets.ts`. Text leaves the editor through `state.sliceDoc()`, which honours `EditorState.lineSeparator`, and never through `doc.toString()`, which always joins lines with LF. The first TEI All validation compiles the schema, which takes seconds; later validations reuse the compiled schema in the worker.

## Staged input and restoration

`staged-input.js` gives one unfinished-input surface ownership through `hasChanges`, `value`, `apply` and `restore`. Ownership binds the session and canonical source captured on mount. A stale Apply is refused and retains recoverable input. Navigation, history and unrelated mutations cannot silently displace changed controls. XML, metadata, inline input and the specialized workspaces use this same boundary; context forms pause while the source or metadata pane owns it.

`session-recovery.js` commits independently keyed checkpoints in one IndexedDB transaction. Its promise resolves only after transaction completion. It converts each document's XML into a Blob at the storage boundary and back on restore, in the [stored form](data.md#local-recovery-and-portable-working-copies), because a structured-clone value holding the text as a string grows with the document and a browser limits the size of one value. `recovery-coordinator.js` copies captured values before queueing while sharing the immutable XML strings, orders writes and explicit-ID deletion, and remains usable after storage failure. Captures made while a write runs wait in one batch, where a later capture of the same session replaces the earlier one. A large document is therefore written once per completed write rather than once per keystroke, and the last capture is always written without a timer delay. A deletion closes the waiting batch, so a later capture is written after it. A document switch awaits its capture's write before it proceeds. `document-facts.js` supplies recovery presentation and restoration and keeps a failed checkpoint visible in the document strip until a later one succeeds; `working-copy.js` supplies portable encoding. The [recovery formats](data.md#local-recovery-and-portable-working-copies) retain unfinished state independently of schema validity.

Restoration establishes the intended recovery identity and document-specific schemas at the load boundary. It restores the dirty baseline and defers automatic persistence until source metadata, images and staged controls are installed. The first checkpoint therefore contains the complete restored state under one identity. Later Undo preserves the restored dirty baseline. Object URLs are recreated; native file permissions must be acquired again.

`project-documents.js` retains the active file and previously opened companions with separate names, sources, encodings, schemas, dirty states, reading preferences and images. It checks active identity, safe filenames and role uniqueness. Switching a companion first captures the outgoing session and persists recovery. The shell checks collection identity and relevant session, source, schema and image state across every asynchronous boundary before replacing the document. Edits or attachments made while storage is pending cancel that replacement. Storage failure leaves the current document available.

The target document's schema settings are installed before its first checkpoint. A newly created document receives its own effective defaults. The outgoing document retains its override in the collection. Saving the active file does not remove recovery needed by dirty companions.

## Source discovery and navigation

Source interpretation is a pipeline of pure projections.

| Module | Responsibility |
| --- | --- |
| `document-inventory.js` | Inventory TEI structures, attributes, distinct values, readable text, facsimile pointers and `xml-model` references |
| `source-profile-rules.js` | Derive capability evidence from observed structures |
| `schema-profile.js` | Inspect ODD, RelaxNG and XSD for conservative vocabulary evidence |
| `navigation-model.js` | Materialize source-backed units with exact ranges and labels |
| `source-profile.js` | Compose document evidence, schema evidence and manifest policy |
| `unit-labels.js` | Supply source-specific navigation and progress terminology |
| `edition.js` | Project reading cells, layers and facsimile alignment from the resolved profile |

Inventories are cached by immutable document identity. Sets retain first-occurrence order when exposing distinct values. `editionFromDocument` reuses an already parsed mutation. Review indexing likewise caches membership, unique IDs, TEI roots and records per document; progress computes one review state per unit without repeated whole-document traversal.

Observed capabilities determine the initial profile. Closed reachable schema evidence can constrain vocabulary, and project `uiProfile` can disable capabilities or request an available primary channel. Ambiguity and unavailable requests remain visible issues. The whole-document range provides the final fallback. Several navigation channels can coexist; the primary channel determines pager, review scope and unit XML. The historical `folios` API contains those primary units, whose labels come from `unit-labels.js`.

Reading granularity follows each local structure. Encoded `w` and `pc` elements yield token cells; other readable source yields exact text runs. `reading-policy.js` selects diplomatic, normalized or apparatus branches while preserving every alternative. Base apparatus reading prefers a lemma and then a reading. A selected witness supplies an explicit attribution policy. Prose respects source adjacency, token spacing respects punctuation and joins, and hidden alternatives contribute no whitespace. CDATA and selections without a safe interactive inverse remain editable through XML.

### Active schema evidence

`validation-view.js` owns the effective schema selection used for both authoring evidence and output. Schema inspection reuses the resolved dependency graph. Closed RelaxNG profiles support positive and negative vocabulary evidence; XSD contributes approximate positive evidence. ODD declarations can supply modules, elements and classes. Multiple vocabulary schemas combine conjunctively. Schematron contributes constraints without vocabulary allowances.

Inspection runs asynchronously and cannot prevent opening a source. Missing dependencies remove negative allowances and disclose partial or unknown evidence. Schema replacement or reset invalidates that evidence and recomputes the derived profile through a projection-only session transaction. Unchanged navigation retains the reading DOM and browser selection. This inspection has no authority to approve output.

## Project policy and mutation workspaces

The [structural merge](../docs/js/editor/structural.js) removes a whitespace-only separator between compatible siblings. For plain TEI paragraphs separated by empty TEI page breaks, it keeps the original intervening XML inside the joined paragraph. It refuses other intervening content and incompatible wrapper attributes. The second wrapper disappears, so the reference check includes pointers from its own surviving descendants. The editor also checks incoming links supported by the collection reader from attached documents before removing the second ID, even if another link is already broken.

`project-manifest.js` validates the declarative project contract and binds files to document types. `schema-set.js` normalizes ordered schema declarations, including legacy ingest forms. `project-path.js` confines relative paths to the granted folder; `project-schema-files.js` resolves nested dependencies relative to their containing schema and terminates cycles. A manifest overrides built-in source-signature fallbacks. The project layer supplies markup, navigation policy, indices, images, interchange and model mapping; [integration](integration.md#project-folder-and-schema-handoff) defines the external handoff.

Mutation modules preserve semantic no-ops and refuse operations without a lossless inverse. Literal input escapes ampersands and rejects XML-illegal characters. Unknown entity spellings cannot acquire a guessed expansion during editing.

| Surface | Projection and mutation boundary |
| --- | --- |
| Reading and inline annotation | Exact cell text, token attributes, wrappers and structural primitives |
| Complete header | `metadata-view.js` inventories every legitimate TEI header descendant and ordinary attribute; scalar changes use descending splices, structured content uses XML |
| Unit XML | Exact unit-span substitution in the complete document |
| Entries | `entry-model.js` supplies unambiguous scalar mappings, creation, ID-safe duplication, protected deletion and revision-bound batch plans |
| Witnesses | `witness-model.js` inventories definitions, groups and direct attestation, supplies explicit reading states and guards referenced identifiers |
| Wenzelsbibel | `wenzels-text-model.js`, `wenzels-image-model.js` and `wenzels-register-model.js` in the project folder edit source-preserving project records |

`entry-workspace.js` adds list filtering, detail forms, creation, reference navigation and batch preview. Display sorting preserves XML order. Duplication rewrites supported internal pointers within the copied source; deletion checks descendant references within the active document. A confirmed batch becomes one canonical change and one history step. Restored fields and targets require a newly computed preview. [Data](data.md#entry-and-witness-encodings) specifies the supported encodings and pointer limits.

`witness-workspace.js` uses the shared staged contract for descriptions, exact witness XML and reading assignments. Reading projection discloses missing, ambiguous, omitted and fragment-boundary states. It does not infer inherited attestation from grouping or reconstruct unencoded witness text.

`xml-records.js` supplies the lossless record operations shared by the register, witness and project models: ID index, new identifiers, attribute and text patches, child appends, guarded removal and note patching.

The generic register in `standoff.js` resolves changes by a document-wide unique `xml:id`. Scalar edits preserve nested markup by refusing to replace structured content. An authority type must select at most one identifier. Before removing an entry or authority identifier, the editor checks attributes outside that subtree for fragment-only pointers to its IDs, including descendants. The check covers whitespace-separated fragments, percent encoding, compact `#range(a,b)` and `#xpointer(id('a'))`. It does not resolve file paths, XML bases or general XPointer expressions.

`starter-profiles.js` and `image-onramp.js` create deterministic TEI for explicitly selected source templates. They do not rebuild existing XML. Starter drafts enter the normal session, recovery and output paths; template availability does not establish a complete specialized workspace.

### Project workspaces

Workspace code reaches the generic editor under `docs/js/editor/` only through the registry. The generic editor still carries built-in examples, a detection profile, an interchange shape and a draft handoff for other projects, which [derivation](derivation.md#base-coupling-a-derivation-meets) lists. Project code lives under `docs/js/projects/<id>/`, behind one entry file `index.js` that exports a workspace object. `docs/js/projects/index.js` is the single registration point listing the installed entry files; a derived tool adds its own entry there. `workspace-registry.js` registers those objects lazily on first use and answers the generic editor's questions:

| Workspace field | Consumer |
| --- | --- |
| `id` | `project-manifest.js` accepts `workspace` only for a registered id; `workspaceFor` selects a workspace from a manifest's `workspace` or a detected profile's `id` |
| `profile` (TEI types, PID pattern, IIIF image template) | `project-profiles.js` detection after the built-in profiles |
| `defaultSchemas` | `withWorkspaceDefaults`, applied on open and per member in `project-output-controller.js` when a project declares no schema |
| `panel`, `createPanel(ctx)` | `editor-app.js`: default panel on open, panel list, panel instance |
| `stagedMode` | `working-copy.js` staged-mode check and the staged restore in `editor-app.js` |
| `draftTeiType` | PAGE import draft type, passed through `mountPageXmlImport` |
| `flags.modelFeatures` | `editor-app.js` hides model features when `false` |
| `examples` | `editor-app.js` adds them to the built-in examples of the Load menu and the `#example=KEY` deep link, shown only on local development hosts |

A declared project schema takes precedence over the default set. The default stays necessary because a granted project folder resolves schema paths only inside that folder, so a manifest cannot reference a schema shipped with the application. Workspace stylesheets are linked from `editor.html`; the shared form, action and note classes (`ed-form*`) of the editorial workspaces live in `css/editorial-forms.css`, while project stylesheets keep project-prefixed classes such as `ed-wb-*`.

In `docs/js/projects/wenzelsbibel/`, `wenzels-workspace.js` composes the project panels over the ordinary session and retained companion collection. `wenzels-form.js` supplies staged ownership. `wenzels-project-checks.js` checks linked records and offers a narrowly guarded, explicit sole-reading repair. `index.js` holds detection, the default schema set (TEI All and `schemas/wenzelsbibel-editorial.sch`), panel, staged mode, draft type, flags and the built-in examples; `wenzels-workspace.css` holds the panel rules. The generic `iconclass-lookup.js` guards user-triggered requests against stale completion. `page-xml-import.js` and `page-xml-onramp.js` produce a separate draft through the same guarded load boundary. [Wenzelsbibel](wenzelsbibel.md) owns these editorial rules.

## Annotation and review projections

The [incoming reference index](../docs/js/editor/xml-records.js) is built on demand for each parsed document. Deletion checks ignore references inside the removed subtree. Register checks use fragment-only links. Entries and witnesses also conservatively protect matching fragments in URI references without resolving their destinations.

`progress-panel.js` projects markup and review independently. It builds navigation buttons only while the list is open. The editor rechecks the session, revision, current unit and write access when a reviewer confirms. A model proposal cannot supply the reserved acceptance token in `ana`.

The reading projection finds the first cell intersecting each resolved span by binary search in document order. Text corrections use the XML layer's decoded-to-raw offsets to keep the original spelling of unchanged edge whitespace, including character references and CRLF.

`span-annotations.js` turns exact, non-overlapping text segments into prefix-faithful boundary anchors and a TEI-level span group. `span-projection.js` resolves those pointers into reading ranges. Group identity travels with every segment so relinking and removal affect the complete discontinuous annotation. Cleanup removes only unreferenced anchors. An interchange projection can refuse shapes its target vocabulary cannot represent.

`annotation-progress.js` derives the Markup navigator from existing layer and note indexes. Filtering changes local UI state only. Result navigation uses the normal staged-input guard; deferred scrolling or focus checks the captured session, revision and view context.

`review-record.js` resolves a unique navigation target, supplies an identifier when needed and appends a review change in the relevant document or corpus-member header. `review-evidence.js` fingerprints the exact review scope; `review-progress.js` distinguishes current, changed, historical and reopened state. Duplicate targets and incompatible revision structures prevent writing. A matching verified record establishes current review only for its encoded scope. Annotation presence and linked register content outside that scope do not establish review.

`proposal-provenance.js` keeps model origin separate from per-responsibility acceptance. Every editor path that confirms a model proposal, the entity confirmation in `standoff.js` and the construct and gap confirmation in `proposal-review.js` and `proposal-gap.js`, routes through its `acceptProposal`. That function records the confirming person from the shared reviewer identity, which `currentReviewer()` in `review-dialog.js` supplies to proposal confirmations and review records alike. Whole-document origin is reconstructed from a root responsibility pointer and its header declaration after loading. The [serialized evidence](data.md#machine-provenance) remains the source of truth for these projections.

## Schema execution and currentness

`schema-validation.js` normalizes effective sources and resolves dependencies. RelaxNG and XSD execute through local libxml2-WASM in a module worker. The client correlates requests, the worker serializes execution, and cancellation terminates active work. Worker failure cannot authorize output. Raw Schematron and compiled SVRL have the explicit [runtime limits](data.md#schema-set-and-validation-result) described in the data contract.

`xml-schema-runtime.js` snapshots primitive inputs and copies the resource map before its first asynchronous step. Compiled validators are keyed by the complete schema graph. A bounded successful-result cache additionally binds exact XML content. Invalid results are not reusable successes; changes to the main grammar or any included resource invalidate reuse. Progress distinguishes preparation, parsing, validation and reuse.

`validation-view.js` binds results to session, revision, document object, projected source and ordered schema key. A custom-schema chooser captures a selection generation and session before reading its file. Replacement, reset and restore invalidate previous choices and abort active validation. Late completion can update only its owning controller and current snapshot. Manual validation clears a prior result so cancellation or runtime failure can be retried.

## Output and file operations

Live checks and package inspection share the [TEI pointer reader](../docs/js/editor/project-references.js). Live checks report the first missing or ambiguous simple fragment in the active XML, including an orphan already present on import. The ID index covers the entire document, including the header and registers. This check is independent of changes to the reading baseline and of schema authorization. A removed pointer leaves nothing to resolve. Detecting its loss requires comparison with the input.

The [split operation](../docs/js/editor/structural.js) changes the first attribute whose [local name is `id`](../docs/js/editor/tei-document.js) in the cloned start tag. If another namespace supplies that attribute before `xml:id`, the clone can retain the original XML ID. This is a code inspection finding, not a tested preservation guarantee.

The [package reference check](../docs/js/editor/project-references.js) requires exactly one target for each supported simple pointer within the captured XML collection. It resolves bare fragments, relative self-links and links between members in unqualified `ref`, `target`, `corresp`, `facs`, `from`, `to`, `wit`, `sameAs`, `copyOf`, `resp`, `ana`, `next`, `prev`, `synch`, `exclude` and `select` on TEI elements. The [bundle builder](../docs/js/editor/project-bundle.js) checks the projected documents before assembling the ZIP. Save and single XML downloads check the active output XML against the projected companions before schema authorization. A failed check blocks delivery. Working copy remains available for recovery.

The [portable path key](../docs/js/editor/project-path.js) compares complete decoded member paths after NFC normalisation and lowercasing. It identifies potential filename collisions, not equivalent targets. A fragment link must match the member name exactly. A spelling that only matches the portable key blocks output and cannot authorise removal of the targeted ID. Repeated or trailing path separators can also change the URI even if the filesystem ignores them. The reader rejects these variants for known members. A collection with conflicting member names is ambiguous. IDs remain case-sensitive. No path or ID is rewritten.

The reader resolves inherited relative `xml:base` values before matching a path. It checks simple IDs, the two IDs in `range(a, b)`, `xpointer(id('a'))` and `element(a)`. This tests target identity, not range order or editorial meaning. An unresolved base, undecoded entity, malformed relative path or unsupported expression such as a positional element path into a known document blocks output and potentially destructive merges. Absolute external URIs and unattached files are not fetched or validated.

Without a collection, explicit self-links are checked against the source filename and, for Inline-GND downloads, the derived output filename. Bare ID fragments remain advisory in standalone XML. [Project capture](../docs/js/editor/editor-app.js) validates a snapshot without installing it as the live collection. An unsuccessful package request therefore changes neither the standalone policy nor the checks on an attached collection.

The output transaction resolves staged input, derives the exact target projection, validates every effective schema and rechecks the captured authorization before delivery. The schema set must be nonempty and every result valid. An unavailable dependency or stale result blocks output.

`output-controller.js` serializes native Save and binds filename, encoding, file version, images and recovery identity to the captured session. It checks currentness across asynchronous file operations and aborts a failed writable stream when supported. An older completed write cannot mark a newer revision saved or remove another session's checkpoint. `file-target.js` allocates unused derived names; image persistence compares actual bytes before reusing files. A download request does not establish disk persistence.

`project-output-controller.js` captures the whole collection, derives each file's target projection and schemas, and obtains separate authorization for every XML member. `project-bundle.js` creates one ZIP only after all decisions remain current. Cancellation, new staging, changed collection metadata or any invalid member prevents package delivery. Decoding checks the archive and restores editing state without importing output authorization.

IndexedDB recovery commits one checkpoint atomically. Native XML and image writes have no cross-file transaction. The validated package supplies a single portable delivery artifact. Capability-gated native handles enhance the [portable file contract](integration.md#browser-files-and-deployment) without changing those guarantees.

## Local SZD source mapping

`/szd-mapping.html` is a development-only page that loads a compact local dataset through `szd-mapping.js`. The [fixture builder](../test/tools/make_szd_mapping_fixture.mjs) reads the external `typesafe-lab` frozen experiment, verifies recorded choices against source spans, converts Unicode codepoint offsets to browser UTF-16 offsets, and copies the selected scans. Dataset and image payloads remain gitignored. The [fixture README](../docs/data/editor/szd-mapping-local/README.md) gives the regeneration command and provenance. The browser receives recorded rule and Jev proposals without reference annotations or correctness labels; this path makes no model-service requests.

Mapping decisions are stored separately from the immutable transcription and proposals. Browser storage and portable JSON bind them to a page identifier and source hash. `szd-mapping-export.js` inserts anchors into the preserved page text and represents overlapping roles with stand-off spans. Decision notes retain origin and individual confirmation, while a facsimile surface links the draft to its scan. A same-tab session-storage handoff enters the existing editor through its normal load boundary as a dirty draft; the transfer payload is removed only after successful loading. The [specification](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md#local-szd-mapping-contract) defines the scope and [design](design.md#local-szd-mapping-interaction) defines review interaction.

`szd-mapping-state.js` owns working-copy validation and the offset conversion between normalized textarea line endings and the original source. Restoration also checks the experiment identifier. A stale tab cannot overwrite a newer browser record. Failed writes retain the changes in memory across page switches and trigger a warning on navigation. An asynchronous file restore is cancelled if the page or decision revision changed while reading. Confirmation is a property of the working copy; it does not identify an authenticated reviewer.

## Remote service boundary

`services/llm.js` keeps built-in providers and a registry of trusted code-level adapters. Project data selects prompts, mappings and responsibility; it cannot supply executable functions. Keys remain in memory and requests omit ambient credentials. Every request is bounded by `REQUEST_TIMEOUT_MS`, including the response body, and ends with a message naming the provider; a cancel through the caller's signal keeps its own error. HTTP failures, an unreachable endpoint and a body that is not JSON become sentences (`describeProviderFailure`), keeping only a provider's own error message as detail. `xml-errors.js` turns the parse errors of Chromium and Firefox into one form, line, column and reason, for the source view, the load status and the output gate. Generated documents and proposals enter structural gates and ordinary canonical mutations. [Integration](integration.md#model-and-authority-services) defines what leaves the browser and how external results enter the editor.
