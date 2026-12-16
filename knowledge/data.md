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
updated: 2026-12-16
language: en
topics: ["[[TEI XML]]"]
related: [specification, architecture, derivation, testing]
---

# teiCrafter Data

This document describes the files the editor core reads and writes. Where a format is shown by the SZD test edition under `test/editions/szd/`, the fact of that edition is marked as such.

## The canonical XML string

The raw XML string of a document is its canonical state. The editor holds it as the text of one CodeMirror state, and the syntax tree, the text view and the checks derive from it. Only UTF-8 opens. A file in UTF-16 or UTF-32, with or without a byte order mark, or with a NUL byte is refused before editing (TC-FID-03). An unedited save writes the bytes of the opened file (TC-FID-01). An inserted line break takes the majority line ending of the document, and a file with mixed endings keeps them. The editor never pretty-prints. It adds an end tag only where a person types a start tag, or `</`, in the XML view and no text follows on the line (TC-FID-04).

## Edition folder

An edition is the module `edition/edition.js` and the files it names, all paths relative to the page that starts the editor ([edition contract](architecture.md#edition-contract)). The core assumes no folder for documents. The SZD test edition shows the full form.

- `edition/edition.js` fills the slots.
- `edition/actions.json` is the action registry.
- `edition/register/` holds the person and organisation registers with their `NOTICE.md`.
- `edition/lobid.js` holds the authority search the edition passes to `authoritySearch`.
- `data/index.json` is the document index, `data/<collection>/` holds the documents of one collection, and the example letter `o_szd.1222.tei.xml` lies at the root of `data/`.

### Collections

A collection is one entry of the slot `collections` with `key`, `label` and `description`. The document list groups the document index by it. In the SZD edition each collection is also a folder under `data/`, which the SZD tools below rely on.

### Working set and import (SZD edition)

`tools/working-set.json` lists the documents of the SZD edition with collection, object identifier, an optional target path and the reason for the choice, and the documents left out with their reason. `tools/import-working-set.mjs` copies the files byte-exactly from a local clone of szd-htr into `test/editions/szd/data/<collection>/` and records each import in `data/IMPORT.md` with the szd-htr commit, the date and the SHA-256 of the copied bytes. A rerun keeps a file that differs from its source, because it was corrected here. These tools, the identifier pattern `o_szd.N` and the source szd-htr belong to the SZD edition and leave with it.

## Action registry

The action registry is a JSON file whose path the slot `actions` names. `actions.js` reads and checks it, and `schema.js` refuses at load an action whose element or attribute the chosen schema does not know (TC-EDT-02). Each action carries:

- `id`, `label`, the letter `key` and the `icon`
- `element` and its `attributes`, each with `name`, `required` and optional value lists
- `dialog`, one of `none`, `person`, `organisation`, `place` or `date`, and `lookup`, which names the register and the authority type queried <!-- verify after step 2: dialog and lookup replaced by a kind per attribute, fixed values, registers, ask and requireOne -->
- `views`, the views that offer it, `suggest`, a pattern that proposes it for a selection, and `enabled`
- `resolves`, the marker it turns into its element, with `kind`, `label` and `marker`, a regular expression written as a string whose first group is the content kept on wrapping

The registry holds no executable code. The settings dialog „Aktionen“ edits switch, label and key and writes the file through the guarded write. The SZD registry holds person, place, organisation, date, deletion, uncertain reading and addition, and its markers are those of the szd-htr transcription.

## Proposal file

An outside producer, such as an LLM agent, hands its annotations for one document as a JSON file. `teicrafter-proposals/0.2` is the declared format of the core, and this section is its one description. The core reads no version field. `proposals.js` reads:

- `document`, the identifier of the document the file belongs to, compared when both the file and the open document provide one. The slot `review.documentId` derives the identifier of the open document
- `producer` or `run`, whose `kind` and `model` the card names
- `proposals`, each with `id`, `text` as in the source, `element` and `attributes` as they belong into the start tag, an optional `offset` or `range`, `context` with `before` and `after`, `occurrence`, `basis` as a list of `kind`, `id`, `label` and `source`, and `doubt`

A proposal is placed at its offset when the text there is unchanged, else by context, else by occurrence. A supplied state outside `proposed`, `proposed-open`, `propose` and `needs_expert`, a reviewer, an attribute `resp` or an attribute outside the action of its element refuses the proposal, and `verdict: "reject"` skips it. An accepted proposal writes its markup with `@resp` pointing to the two role declarations of the slot `review` in `titleStmt`, the producer and the review (TC-PRO-01). The target adds a proposal that sets attributes on an existing element, anchored by its `xml:id` where it has one, else by the text anchor together with the element name. The present code only wraps.

`tools/proposals-from-copy.mjs` turns an annotated working copy of an SZD document into a proposal file and refuses a copy whose transcription differs from the original.

## Review log

Saving the review writes `<document>.pruefung.json` as a download, with the document identifier, the proposal file, the producer and each decision as accepted, rejected or edited with its time.

## Editor record and working state

The working state lives in the file. `revisionDesc/@status` holds `draft` or `approved`, a missing `revisionDesc` counts as `draft`, and the states between, checking and ready, are computed and not stored. Acceptance writes `status="approved"` and a dated `change` with `status="approved"` as one undoable transaction, creating `revisionDesc` as the last child of the header where it is missing. A save of a text changed since its acceptance writes `draft` back (TC-SAV-04). The status is read from the `revisionDesc` child of the first `teiHeader` in the TEI namespace, prefixed or not.

The editor record names a pseudonymous editor and is on only when the edition fills the slot `editorRecord`. Each browser keeps a short code that its user enters, never a real name. With a code set, a save that changes the text declares it once in `titleStmt` and adds one `change` with `@who` per editor and day, and an acceptance names the same `@who`. The slot gives the identifier form, the declaration and the note. Browser storage holds only preferences, the code and the chosen view, under the `storageKey` of the edition, and never document text.

## Document index

The document index is a JSON file whose path the slot `documents` names. It lists per collection each document with `path`, `objectId` (the identifier the list shows), an optional `shelfmark`, `title`, `pages`, `open` (the number of places of open work) and `status` (the working state as the editor reads it). The editor reads it for the document list instead of every file. In the SZD edition `tools/build-document-index.mjs` builds it from the working set and the files with the functions the editor uses, and a browser case fails when the file is stale.

## Registers

A register of the present code is a prebuilt JSON file named in the slot `person` or `organisation`, with the reference forms of that slot. <!-- verify after step 2: a register is named by a reference attribute and may be a selection of elements with xml:id in the document --> The SZD edition builds its registers with `tools/build-person-index.mjs` and `tools/build-organisation-index.mjs` from the indexes of Stefan Zweig Digital, with source and licence in `edition/register/NOTICE.md`. Its reference forms, the person index as `#SZDPER.n`, GND URIs with `http://d-nb.info/gnd/`, places as GND and GeoNames in one `@ref` and organisations as GND or index URI, are facts of that edition.

<a id="licence-boundary"></a>

## Source material and rights

Research data whose licence does not permit redistribution stays out of the repository. Every TEI file and register of the SZD test edition carries a notice with its source and licence, `data/NOTICE.md` for the example letter, `data/IMPORT.md` for the working set and `edition/register/NOTICE.md` for the registers, all CC BY 4.0 per Stefan Zweig Digital. Their transcriptions are unreviewed machine output. The example poem under `docs/data/` carries its own `NOTICE.md`. The licence boundary of the frozen application stands in its [data](frozen/application-data.md#source-material-and-rights).
