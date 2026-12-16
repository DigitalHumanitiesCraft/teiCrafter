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

This document describes the architecture of the editor core, whose requirements stand in the [specification](specification.md). It describes the target that the [plan](plan.md) builds from the starting state under [`core/`](../core/README.md), and names where the starting state differs.

## Conceptual model

The conceptual model of the core, the terms in which documents, editions, operations and states relate, is being drafted and will stand here.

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

Of the modules below, `xmlscan.js`, `escape.js` and `worker-client.js` exist. The other rows are the target, and their last column names where the code lies today. Line comparison already exists as `core/docs/js/diff.js`, which imports nothing.

| Module | Task | Taken from |
| --- | --- | --- |
| `xmlscan.js` | One tokenizer without regular expressions for tags, comments, CDATA sections, processing instructions and the document type declaration with its internal subset, a sequential reader of the attributes of one tag, and helpers that find an element by its path, read or change one attribute as a point change, say why a range is not character data and delimit a character reference by the name rules of XML 1.0, fifth edition, which the tokenizer follows range by range for every name. It stops at the first construct it cannot read and returns the offset and the reason, and from there on the text counts as unread. It imports nothing, because other editors copy it unchanged | Written new in `core/docs/js/lib/` |
| `escape.js` | Escaping of inserted text and attribute values, decoding of a value as written, and the check for characters that XML forbids, which returns the place of the first | Written new in `core/docs/js/lib/` |
| `bytes.js` | Decoding and encoding without normalisation, the guarded write with the check that the text can be encoded and the reading back after the write | Wenzelsbibel `filebytes.js`, same logic as the core's `files.js` |
| `diff.js` | Line comparison and conflict markers | Either editor |
| `header.js` | Working state, acceptance, withdrawal, editor record and role declaration as planned operations | `state.js` of both editors and the role declaration of the proposal layer, moved onto `xmlscan.js` |
| `pages.js` | Page index kept through edits | Wenzelsbibel `tei.js`, made aware of comments |
| `operations.js` | Planning of named operations with their changes and the identifiers they declare | Action registry of the core |
| `worker-client.js` | One client for workers with request identifiers, time limit and replacement of a worker that hangs | Written in `core/docs/js/lib/` after the Wenzelsbibel `check.js` |

Several independent readers of the same XML can disagree about where an element lies, and a comment or an attribute value in a document then redirects an edit, which TC-SEC-02 excludes. Every reader that decides where the editor writes therefore becomes a caller of `xmlscan.js`. In the present code these are the role declaration, the attribute setter, the stored status, the acceptance, the withdrawal, the work record, the placing of proposals, the check of a selection and the text view, which takes the part it shows, the offsets of its marks, its references and the check of every place it writes to from the tokens of the scanner. The text view admits an exact list of user events, judges each change by what the view draws for the source it would remove, and moves a caret that lies before the first or behind the last visible text to that text. The proposal layer looks through tags for the nearest character beyond an edge, and the document list takes the answer of a check from `app.js` only for the text the file holds, without changing its entries. Every write to the status area passes one function in `app.js`. They still live in `state.js`, `proposals.js`, `actions.js`, `menu.js` and `textview.js`. The role declaration, the acceptance, the withdrawal and the work record return their edits together with a reason, and no edits with a reason means that the place to write could not be determined. The attribute setter returns the changed tag, or no tag and a reason. The placing of proposals returns a range, a reason, or nothing for a passage it cannot place, and the check of a selection returns its reason as a string. The stored status and the attribute reader of the text view return a value alone, which is empty where they find nothing or cannot read. The readers that only feed the display, the open spots and the document date, stay tolerant so that a half-typed tag does not empty them. The Lezer grammar cannot confirm the end of a document type declaration with an internal subset, so libxml2 confirms it in the tests. The scanner plans and does not examine itself. Three parsers already read the document beside it, the syntax tree of the editor, the DOM parser of the browser and libxml2 in the worker, and lxml reads it in the fidelity chain. The check before a write and the check `scanners-agree` compare the result of the scanner with one of them.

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

The slots are not designed beforehand. The plan derives the SZD edition, the Hersch edition and two editions from outside, an account book and a language corpus, and every place where a derivation has to change a core file becomes a slot or a correction of the core. The reviews of the starting state expect these places:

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

`wellformed.js` reads libxml2 for the check worker through the low-level functions of the vendored library, because the wrapper of that library turns every message into an exception and keeps neither its level nor its code. A warning then stays a warning, and a limit of the parser is recognised by its code and never by text a document can put into a message. Level and code are read from the error structure at fixed offsets, a deliberate shortcut that the unit tests of the module pin and that ends when the library exposes both. A lone surrogate and an empty text are decided before libxml2 is asked, because the parser is handed UTF-8 and would read another text than the editor holds. Under a declared version 1.1 the module decides by the productions of both recommendations what the parser, which reads by the rules of 1.0, cannot: a restricted character written raw is found before the parser runs, the line ends of 1.1 are handed over as spaces so that the lines of the editor stay, and a refused character reference is judged by its code point. The header facts come from the first `teiHeader` in the TEI namespace, in the worker and in `documentFacts` of the page alike. A worker that answers with a runtime error is replaced. The parser of the browser decides nothing that is shown. It guards one step, a save or an acceptance of a text the worker has not answered for.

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

## Local SZD source mapping

The local SZD source mapping belongs to the frozen application and is described in its [architecture](frozen/application-architecture.md#local-szd-source-mapping).
