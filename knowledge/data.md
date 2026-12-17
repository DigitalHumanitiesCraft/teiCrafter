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
status: active
created: 2026-12-16
updated: 2026-12-17
language: en
topics: ["[[TEI XML]]"]
related: [specification, architecture, derivation, testing]
---

# teiCrafter Data

This document specifies the file formats the editor core reads and writes. Slot options that configure how an edition binds these files are defined in [`docs/core/edition.schema.json`](../docs/core/edition.schema.json). Where a format is illustrated by the SZD test edition under `test/editions/szd/`, that fact is marked as belonging to the edition.

## The canonical XML string

The raw XML string of a document is its canonical state. The editor holds it as the text of one CodeMirror state, and the syntax tree, the text view and the checks derive from it. Only UTF-8 opens. A file in UTF-16 or UTF-32, with or without a byte order mark, or containing a NUL byte is refused before editing, as is a file whose XML declaration names an encoding other than UTF-8 (TC-FID-03). An unedited save writes the exact bytes of the opened file (TC-FID-01). An inserted line break takes the majority line ending of the document, and a file with mixed endings keeps them. The editor never pretty-prints. It adds an end tag only where a person types a start tag or `</` in the XML view and no text follows on the line (TC-FID-04).

## Companion documents

Where the edition configures `companions` in [`edition.schema.json`](../docs/core/edition.schema.json), a document names its companions through `xi:include` elements in the XInclude namespace whose `@href` is a bare file name, such as `<xi:include href="kodex-buch.facs.xml"/>` in the book file of the trial edition `test/editions/codex/`. The local name of the companion's root element determines its role. Each companion keeps its own line endings and, like the main document, is read and written as UTF-8 only. The main document carries the working state and the editor record, and when saved as new files the companions take names derived from the new document name (TC-EDT-15, TC-SAV-08). An include of any other form is reported as unresolved.

## Edition folder

An edition is the module `edition/edition.js` and the files it references, with all paths relative to the page that starts the editor ([edition contract](architecture.md#edition-contract), [`edition.schema.json`](../docs/core/edition.schema.json)). The core assumes no fixed folder for documents. The example edition under `docs/` shows the minimal layout, with `edition.js`, `actions.json` and the poem in `data/`, whose persons stand in the `listPerson` of its `standOff`. The SZD test edition shows the full layout.

- `edition/edition.js` fills the slots.
- `edition/actions.json` holds the action registry.
- `edition/register/` holds the person and organisation registers with their `NOTICE.md`.
- `edition/lobid.js` and `edition/gnd.js` hold the GND search and identifier check referenced by `authorities`.
- `edition/template.tei.xml` is the template for a new document.
- `data/index.json` is the document index, `data/<collection>/` holds the documents of one collection, and the example letter `o_szd.1222.tei.xml` lies at the root of `data/`.

### Collections

The document list groups the document index by the collections declared in the `collections` slot of [`edition.schema.json`](../docs/core/edition.schema.json). In the SZD edition each collection is also a folder under `data/`, which the SZD tools below rely on.

### Working set and import (SZD edition)

`test/editions/szd/tools/working-set.json` lists the documents of the SZD edition with collection, object identifier, an optional target path and the reason for inclusion, together with the documents left out and their reason. `import-working-set.mjs` beside it copies the files byte-identically from a local clone of szd-htr into `test/editions/szd/data/<collection>/` and records each import in `data/IMPORT.md` with the szd-htr commit, the date and the SHA-256 of the copied bytes. A rerun keeps any file that differs from its source because it was corrected here. These tools, the identifier pattern `o_szd.N` and the source szd-htr belong to the SZD edition and leave with it.

## Action registry

The action registry is a JSON file whose path is set by the `actions` slot. It holds `actions`, a list of entries each describing one kind of mark. At load time the core refuses any entry with an unknown key, an element or attribute unknown to the chosen schema, or a value kind that contradicts the schema (TC-EDT-02). Each entry carries the fields below.

- `id`, `label`, the letter `key` and optionally `icon`, a symbol of the core
- `element` and optional `fixed` attribute values that distinguish this kind of mark from others of the same element so the most specific matching entry applies
- `attributes`, one rule per attribute with `name` and optional `label`, `kind` (`text`, `list`, `reference`, `date`, `number`), `values` (a string or an object with `value`, `label` and `meaning`), `registers` (keys of the `registers` slot), `authorities` (keys of the `authorities` slot with the search type), `required`, and `ask` (prompted on creation), while omitted properties are derived from the RELAX NG schema ([attribute rules](architecture.md#attribute-rule-and-value-editor))
- `requireOne`, groups of attribute names of which at least one must be set
- `replaces` and `within` for a structural part replacing a whole element such as a paragraph inside a parent, where `within` alone restricts the entry to marks inside that parent
- `wraps`, which set to `false` restricts the entry to elements already present in the text whose attributes the action menu offers around the caret (TC-EDT-13)
- `views` (which views offer the entry), `suggest` (a pattern proposing it for a selection) and `enabled`
- `resolves`, the transcription marker it turns into its element, with `kind`, `label` and `marker`, a regular expression string whose first capturing group is the text kept on wrapping

The registry holds no executable code. The actions dialog edits `enabled`, `label` and `key` and writes the file through the guarded write. The SZD registry covers person, place, organisation, date, deletion, uncertain reading, addition and letter parts (date line and salutation in `opener`, closing salutation and signature in `closer`), resolving the markers of the szd-htr transcription.

## Proposal file

An outside producer, such as a Large Language Model (LLM) agent, hands its annotations for one document as a JSON file. `teicrafter-proposals/0.2` is the declared format of the core, and this section is its single description. The core reads no version field. A proposal file carries the fields below.

- `document`, the identifier of the target document, compared when both the file and the open document provide one (derived for the open document via `review.documentId`)
- `producer` or `run`, whose `kind` and `model` the review card displays
- `proposals`, each with `id`, `text` as in the source, `element` and `attributes` for the start tag, an optional `offset` or `range`, `context` with `before` and `after`, `occurrence`, `basis` as a list of `kind`, `id`, `label` and `source`, and `doubt`

A proposal is placed at its offset when the text there is unchanged, else by context, else by occurrence. A supplied state outside `proposed`, `proposed-open`, `propose` and `needs_expert`, a reviewer field, an attribute `resp` or an attribute outside the action of its element causes the proposal to be refused, and `verdict: "reject"` skips it. An accepted proposal writes its markup with `@resp` pointing to the producer and reviewer role declarations in `titleStmt` (TC-PRO-01). The target adds proposals that set attributes on an existing element, anchored by its `xml:id` where present or else by text anchor and element name. The current code only wraps.

`test/editions/szd/tools/proposals-from-copy.mjs` converts an annotated working copy of an SZD document into a proposal file and refuses any copy whose transcription differs from the original.

## Review log

Saving the review writes `<document>.pruefung.json` as a download containing the document identifier, the proposal file name, the producer and each decision as accepted, rejected or edited with its timestamp.

## Editor record and working state

The working state lives in the TEI file. `revisionDesc/@status` holds `draft` or `approved`, a missing `revisionDesc` counts as `draft`, and intermediate states (checking, ready) are computed rather than stored. Acceptance writes `status="approved"` and a dated `change` with `status="approved"` as one undoable transaction, creating `revisionDesc` as the last child of the header when missing. Saving text changed since acceptance writes `draft` back (TC-SAV-04). Status is read from the `revisionDesc` child of the first `teiHeader` in the TEI namespace, prefixed or not.

An edition that configures `acceptance` in [`edition.schema.json`](../docs/core/edition.schema.json) keeps the working state per division instead (TC-SAV-09). Divisions are the outermost elements of the configured local name in the TEI namespace outside `teiHeader`, each carrying an `xml:id`. Acceptance appends `<change when="..." status="approved" target="#a #b">` naming every division of the document, and saving changed text appends `<change when="..." status="draft" target="...">` naming the accepted divisions, leaving `revisionDesc/@status` untouched. A division counts as accepted when the last `change` in document order naming it in `@target` accepts it, and the document counts as accepted when all of its divisions are accepted. A codex whose books were split into files and accepted individually is therefore accepted once all book records stand in its header. Slot options in [`edition.schema.json`](../docs/core/edition.schema.json) control division scope, status lookup, withdrawal target and wording, and whether per-division state applies only to documents using `xi:include`, allowing an edition to continue records written by an earlier editor.

The editor record identifies a pseudonymous editor when the edition configures `editorRecord` in [`edition.schema.json`](../docs/core/edition.schema.json). Each browser keeps a short code entered by the person editing, never a real name. When a code is set, a save that changes the text declares it once in `titleStmt` and appends one `change` with `@who` per editor and day, and an acceptance uses the same `@who`. Browser storage holds only preferences, the code and the chosen view under the edition's `storageKey`, and never document text.

## Document index

The document index is a JSON file whose path is set by the `documents` slot. It lists per collection each document with `path`, `objectId` (shown in the list), optional `shelfmark`, `title`, `pages`, `open` (number of open-work spots) and `status` (working state as read by the editor). The editor reads this index for the document list instead of fetching every file. `tools/build-document-index.mjs DIR` generates it from `DIR/data/` using the editor's own readers (for the SZD edition with `--list` and its working set), and `tools/check-edition.mjs` and a browser test fail when the index is stale. A local folder opened through the `folder` slot ([`edition.schema.json`](../docs/core/edition.schema.json)) may hold an index of the same format whose paths resolve inside that folder (TC-EDT-17).

## Registers

Registers configured in [`edition.schema.json`](../docs/core/edition.schema.json) take one of two data forms.

- A register file is a JSON object whose `entries` (or `persons`) array holds objects with an identifier and a name (by default `id` and `name`), optional `dates`, an optional kind field when one file holds several entity kinds, and optional `search` folded words (derived from name and identifier when absent). Additional fields, such as authority identifiers, are preserved. A local writable register file is refused on opening if it is not valid JSON, lacks the entry array, holds an entry without a text identifier or name or with an unknown kind, or repeats an identifier within one kind. New entries are appended after the last entry with matching indentation and line endings, writing optional fields as `""` and leaving the rest of the file's bytes unchanged. Reference formatting, field mapping, multi-kind bindings and new-entry forms are configured in [`edition.schema.json`](../docs/core/edition.schema.json).
- A document-internal register consists of elements of a configured name with `xml:id` in the open document, each labelled by a configured child element, read live from the current text and referenced as `#<id>`. A name element in `standOff` acts as such a register entry rather than a mark lacking a reference.

The SZD edition builds its registers with `build-person-index.mjs` and `build-organisation-index.mjs` in `test/editions/szd/tools/` from the indexes of Stefan Zweig Digital, with source and licence in `edition/register/NOTICE.md`. Its reference forms (`#SZDPER.n` for the person index, `http://d-nb.info/gnd/` for GND URIs, combined GND and GeoNames in one `@ref` for places, and GND or index URI for organisations) belong to that edition.

## Reserved word indices

Under the word model (`words.reserved` in [`edition.schema.json`](../docs/core/edition.schema.json)), an edition can place a JSON side file beside the document and point to an object inside it, such as `{ "tokens": { "w": 40 } }` at path `["tokens"]` in `test/editions/words/data/reserved.json`. That object maps names to whole numbers or lists of whole numbers, which the edition's `newId` function reads as indices reserved by other files. Loading rules, the size limit and fallback behaviour on missing or malformed files are specified in [TC-EDT-18](specification.md#tc-edt-18-word-model).

<a id="licence-boundary"></a>

## Source material and rights

Research data whose licence does not permit redistribution stays out of the repository. Every TEI file and register of the SZD test edition carries a notice with its source and licence, `data/NOTICE.md` for the example letter, `data/IMPORT.md` for the working set and `edition/register/NOTICE.md` for the registers, all CC BY 4.0 per Stefan Zweig Digital. Their transcriptions are unreviewed machine output. The example poem under `docs/data/` carries its own `NOTICE.md`.
