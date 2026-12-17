---
title: teiCrafter Data
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Data
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/data
status: draft
created: 2026-12-16
updated: 2026-12-17
language: en
topics: ["[[TEI XML]]"]
related: [specification, architecture, derivation, testing]
---

# teiCrafter Data

This document describes the files the editor core reads and writes. Where a format is shown by the SZD test edition under `test/editions/szd/`, the fact of that edition is marked as such.

## The canonical XML string

The raw XML string of a document is its canonical state. The editor holds it as the text of one CodeMirror state, and the syntax tree, the text view and the checks derive from it. Only UTF-8 opens. A file in UTF-16 or UTF-32, with or without a byte order mark, or with a NUL byte is refused before editing, as is a file whose XML declaration names another encoding than UTF-8 (TC-FID-03). An unedited save writes the bytes of the opened file (TC-FID-01). An inserted line break takes the majority line ending of the document, and a file with mixed endings keeps them. The editor never pretty-prints. It adds an end tag only where a person types a start tag, or `</`, in the XML view and no text follows on the line (TC-FID-04).

## Companion documents

Where the edition sets the slot `companions`, a document names its companions by `xi:include` elements in the XInclude namespace whose `@href` is a bare file name, such as `<xi:include href="kodex-buch.facs.xml"/>` in the book file of the trial edition `test/editions/codex/`. The local name of the root element of a companion gives its role. Each companion keeps its own line endings and, like the document, is read and written as UTF-8 only. The document carries the working state and the editor record, and saved as new files the companions take names derived from the new name of the document (TC-EDT-15, TC-SAV-08). An include of any other form is named as not resolved.

## Edition folder

An edition is the module `edition/edition.js` and the files it names, all paths relative to the page that starts the editor ([edition contract](architecture.md#edition-contract)). The core assumes no folder for documents. The example edition under `docs/` shows the small form, with `edition.js`, `actions.json` and the poem in `data/`, whose persons stand in the `listPerson` of its `standOff`. The SZD test edition shows the full form.

- `edition/edition.js` fills the slots.
- `edition/actions.json` is the action registry.
- `edition/register/` holds the person and organisation registers with their `NOTICE.md`.
- `edition/lobid.js` and `edition/gnd.js` hold the search and the identifier check of the GND, which the slot `authorities` names.
- `edition/template.tei.xml` is the template of a new document.
- `data/index.json` is the document index, `data/<collection>/` holds the documents of one collection, and the example letter `o_szd.1222.tei.xml` lies at the root of `data/`.

### Collections

A collection is one entry of the slot `collections` with `key`, `label` and `description`. The document list groups the document index by it. In the SZD edition each collection is also a folder under `data/`, which the SZD tools below rely on.

### Working set and import (SZD edition)

`test/editions/szd/tools/working-set.json` lists the documents of the SZD edition with collection, object identifier, an optional target path and the reason for the choice, and the documents left out with their reason. `import-working-set.mjs` beside it copies the files byte-exactly from a local clone of szd-htr into `test/editions/szd/data/<collection>/` and records each import in `data/IMPORT.md` with the szd-htr commit, the date and the SHA-256 of the copied bytes. A rerun keeps a file that differs from its source, because it was corrected here. These tools, the identifier pattern `o_szd.N` and the source szd-htr belong to the SZD edition and leave with it.

## Action registry

The action registry is a JSON file whose path the slot `actions` names. It holds `actions`, a list of entries, each describing one kind of mark. `actions.js` reads and checks it and refuses an entry with an unknown key, and `schema.js` refuses at load an action whose element or attribute the chosen schema does not know, or whose kind contradicts the schema (TC-EDT-02). Each entry carries:

- `id`, `label`, the letter `key` and optionally the `icon`, a symbol of the core
- `element` and `fixed`, attribute values that tell this kind of mark apart from others of the same element, so that the most specific matching entry describes a mark
- `attributes`, one rule each with `name` and optionally `label`, `kind` (`text`, `list`, `reference`, `date`, `number`), `values` (a value or an object with `value`, `label` and `meaning`), `registers`, the keys of the slot `registers` a reference points into, `authorities`, the keys of the slot `authorities` with the type each searches for, `required`, and `ask` for a value the dialog asks for when the mark is made, while what a rule leaves out comes from the schema
- `requireOne`, groups of attribute names of which one must be set
- `replaces` and `within`, for a part that takes the place of a whole element such as a paragraph inside a parent element, where `within` alone restricts the entry to marks inside that parent
- `wraps`, which set to `false` keeps the entry to elements the text already holds, whose attributes the action menu offers around the caret (TC-EDT-13)
- `views`, the views that offer it for wrapping, or at all where `wraps` is `false`, `suggest`, a pattern that proposes it for a selection, and `enabled`
- `resolves`, the marker it turns into its element, with `kind`, `label` and `marker`, a regular expression written as a string whose first group is the content kept on wrapping

The registry holds no executable code. The actions dialog edits switch, label and key and writes the file through the guarded write. The SZD registry holds person, place, organisation, date, deletion, uncertain reading and addition and the parts of a letter, date line and salutation in `opener`, closing salutation and signature in `closer`, and its markers are those of the szd-htr transcription.

## Proposal file

An outside producer, such as an LLM agent, hands its annotations for one document as a JSON file. `teicrafter-proposals/0.2` is the declared format of the core, and this section is its one description. The core reads no version field. `proposals.js` reads:

- `document`, the identifier of the document the file belongs to, compared when both the file and the open document provide one. The slot `review.documentId` derives the identifier of the open document
- `producer` or `run`, whose `kind` and `model` the card names
- `proposals`, each with `id`, `text` as in the source, `element` and `attributes` as they belong into the start tag, an optional `offset` or `range`, `context` with `before` and `after`, `occurrence`, `basis` as a list of `kind`, `id`, `label` and `source`, and `doubt`

A proposal is placed at its offset when the text there is unchanged, else by context, else by occurrence. A supplied state outside `proposed`, `proposed-open`, `propose` and `needs_expert`, a reviewer, an attribute `resp` or an attribute outside the action of its element refuses the proposal, and `verdict: "reject"` skips it. An accepted proposal writes its markup with `@resp` pointing to the two role declarations of the slot `review` in `titleStmt`, the producer and the review (TC-PRO-01). The target adds a proposal that sets attributes on an existing element, anchored by its `xml:id` where it has one, else by the text anchor together with the element name. The present code only wraps.

`test/editions/szd/tools/proposals-from-copy.mjs` turns an annotated working copy of an SZD document into a proposal file and refuses a copy whose transcription differs from the original.

## Review log

Saving the review writes `<document>.pruefung.json` as a download, with the document identifier, the proposal file, the producer and each decision as accepted, rejected or edited with its time.

## Editor record and working state

The working state lives in the file. `revisionDesc/@status` holds `draft` or `approved`, a missing `revisionDesc` counts as `draft`, and the states between, checking and ready, are computed and not stored. Acceptance writes `status="approved"` and a dated `change` with `status="approved"` as one undoable transaction, creating `revisionDesc` as the last child of the header where it is missing. A save of a text changed since its acceptance writes `draft` back (TC-SAV-04). The status is read from the `revisionDesc` child of the first `teiHeader` in the TEI namespace, prefixed or not.

An edition that sets the slot `acceptance` keeps the working state per division instead (TC-SAV-09). The divisions are the outermost elements of the named local name in the TEI namespace outside the `teiHeader`, each with its `xml:id`. An acceptance adds `<change when="…" status="approved" target="#a #b">` naming every division of the document, and a save of a changed text adds `<change when="…" status="draft" target="…">` naming the accepted divisions of the document. `revisionDesc/@status` stays as it is. A division counts as accepted when the last change in document order whose `@target` names it accepts it, and the document when every one of its divisions is accepted. A codex whose books were cut into files and accepted one by one is accepted once the records of all its books stand in its header.

The options of the slot set what the records name, so an edition can continue the records an earlier editor wrote. `inside: "body"` takes the divisions of the `body` alone, `read: "first"` reads the state from the last change naming the first division, `withdraw: "recorded"` makes a withdrawal repeat the `@target` of that change, `withdrawalWho` names the pseudonymous editor in its `@who` where the text declares them or the record of the same save does, `withdrawalNote` fixes its note, and `onlyIncluded` keeps the state per division only in a document that includes other files through `xi:include`, any other keeping it in `revisionDesc/@status`.

The editor record names a pseudonymous editor and is on only when the edition fills the slot `editorRecord`. Each browser keeps a short code that its user enters, never a real name. With a code set, a save that changes the text declares it once in `titleStmt` and adds one `change` with `@who` per editor and day, and an acceptance names the same `@who`. The slot gives the identifier form, the declaration and the note. Browser storage holds only preferences, the code and the chosen view, under the `storageKey` of the edition, and never document text.

## Document index

The document index is a JSON file whose path the slot `documents` names. It lists per collection each document with `path`, `objectId` (the identifier the list shows), an optional `shelfmark`, `title`, `pages`, `open` (the number of places of open work) and `status` (the working state as the editor reads it). The editor reads it for the document list instead of every file. `tools/build-document-index.mjs DIR` builds it from the documents under `DIR/data/` with the functions the editor uses, for the SZD edition with `--list` and its working set, and `tools/check-edition.mjs` and a browser case fail when the file is stale. A folder the person opens for its documents may hold an index of the same form at the path the slot `folder` names, whose paths are read from the folder (TC-EDT-17).

## Registers

A register is an entry of the slot `registers`, which an attribute rule names under `registers`. It takes one of two forms.

- A register file is a JSON object whose list `entries` (or `persons`) holds objects with an identifier and a name, by default in `id` and `name` and otherwise in the fields `fields` names, optionally `dates`, the kind in the field `kinds.field` where the register holds several kinds, and `search`, the folded words the entry is found by, which the editor makes from name and identifier where a file lacks it. Further fields, such as identifiers of authorities, stay as the file has them. `file` is a file served with the edition, and `local` the file name of a register file in the data the person opens on the computer, which the editor reads instead and writes new entries into. Such a file is refused on opening where it is no JSON, lacks the list, holds an entry without identifier or name as text or of a kind the register does not know, or holds an identifier twice within one kind. A new entry holds every field of `newEntry` in its order, an optional one empty as `""`, and is added after the last entry with its indentation and line endings, so the rest of the file keeps its bytes. A reference names an entry by the prefix of the register and the identifier, bare by default, and the functions `ref`, `idOf` and `isId` of the slot take precedence.
- A register from the document, `element` and `name`, is the list of elements of that name with an `xml:id` in the open document, each named by its child `name`, read from the current text and referenced as `#` and the identifier. A name in a `standOff` is such an entry and no mark that lacks its reference.

The SZD edition builds its registers with `build-person-index.mjs` and `build-organisation-index.mjs` in `test/editions/szd/tools/` from the indexes of Stefan Zweig Digital, with source and licence in `edition/register/NOTICE.md`. Its reference forms, the person index as `#SZDPER.n`, GND URIs with `http://d-nb.info/gnd/`, places as GND and GeoNames in one `@ref` and organisations as GND or index URI, are facts of that edition.

## Reserved word indices

Under the word model an edition can name in `words.reserved` a JSON file beside the document and a path into it, such as `{ "tokens": { "w": 40 } }` with the path `tokens` in `test/editions/words/data/reserved.json`. The object at the path maps names to whole numbers or lists of them, which the function `newId` of the edition reads as the indices other files reserve. Where it is read from, its limits and what happens when it is missing or malformed stand in TC-EDT-18.

<a id="licence-boundary"></a>

## Source material and rights

Research data whose licence does not permit redistribution stays out of the repository. Every TEI file and register of the SZD test edition carries a notice with its source and licence, `data/NOTICE.md` for the example letter, `data/IMPORT.md` for the working set and `edition/register/NOTICE.md` for the registers, all CC BY 4.0 per Stefan Zweig Digital. Their transcriptions are unreviewed machine output. The example poem under `docs/data/` carries its own `NOTICE.md`.
