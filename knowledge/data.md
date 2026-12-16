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

This document describes the data the editor core reads and writes. The present code under `core/docs/` still carries the formats of the SZD edition, so several sections name a fact of that edition, which is marked as such and leaves the core when the edition is separated in step 1 of [version 0.2.0](plan.md#version-020).

## The canonical XML string

The raw XML string of a document is its canonical state. The editor holds it as the text of one CodeMirror state, and the syntax tree, the text view and the checks derive from it. Only UTF-8 opens. A file in UTF-16 or UTF-32, with or without a byte order mark, or with a NUL byte is refused before editing (TC-FID-03). An unedited save writes the bytes of the opened file, including a byte order mark, line endings of any kind or mixture, the final line break, character references, quoting and the form of empty elements (TC-FID-01). Inserted line breaks take the line ending of the document, which is its majority ending, and a file with mixed endings keeps them. The editor never pretty-prints and never closes a tag on its own (TC-FID-04).

## Edition folder

The target is one folder per edition with its module `edition.js`, its action registry, its labels, its registers and its data ([architecture](architecture.md#layout-of-the-core), TC-EDN-01). In the starting state the edition is part of the core.

- `docs/core/js/source.js` holds the configuration of the SZD edition, with its name and storage key, the collections, the title split, the IIIF manifest rule, the document date, element suggestions, the path of the action registry, the schema list, the person, organisation and place forms, the editor record, the review roles and the text view. The generic modules import it, and `openWorkFor` derives the detectors of open work from the registry.
- `test/editions/szd/data/` holds the action registry, the document index, the registers under `register/`, the example letter `o_szd.1222.tei.xml` at its root and one folder per collection.
- `docs/core/schemas/` holds the pinned TEI P5 4.11.0 TEI All in RELAX NG, the fallback of the schema list.

### Collections

A collection is one folder under `data/` and one entry of `source.collections` with `key` (the folder name), `label` and `description`. The document list, `tools/build-document-index.mjs` and `tools/import-working-set.mjs` read the collections from there. The SZD edition has the collections of its holdings, correspondence, life documents, works and the essay files, each with its own TEI profile, and keeps its example letter at the root of `data/`, where the checks open it through `?doc=`. How a collection is set up in the present starting state stands in the [README](../README.md).

### Working set and import

`tools/working-set.json` lists the documents of the SZD edition with collection, object identifier, an optional target path and the reason for the choice, and the documents left out with their reason. `tools/import-working-set.mjs` copies the files byte-exactly from a local clone of szd-htr into `data/<collection>/` and records each import in `data/IMPORT.md` with the szd-htr commit, whether the file is tracked there, the date and the SHA-256 of the copied bytes. A rerun keeps a file that differs from its source, because it was corrected here. The import, the object identifier pattern `o_szd.N` and the szd-htr source are facts of the SZD edition.

## Action registry

`data/actions.json` lists the annotation actions as data. `docs/core/js/actions.js` reads and checks it, and `docs/core/js/schema.js` refuses at load an action whose element or attribute the chosen schema does not know (TC-EDT-02). Each action carries:

- `id`, `label`, the letter `key` and the `icon`
- `element` and its `attributes`, each with `name`, `required` and optional value lists
- `dialog`, one of none, person, organisation, place or date, and `lookup`, which names the register and the authority type queried. The target replaces the dialog by a kind per attribute, `text`, `list`, `reference`, `date` or `number`, and a `reference` names its register (TC-EDT-06)
- `views`, the views that offer it, `suggest`, a pattern that proposes it for a selection, and `enabled`
- `resolves`, the marker it turns into its element, with `kind`, `label` and `marker`, a regular expression written as a string whose first group is the content kept on wrapping

The registry holds no executable code. The settings dialog „Aktionen“ edits switch, label and key and writes the file through the guarded write. The SZD registry holds person, place, organisation, date, deletion, uncertain reading and addition, and its markers are those of the szd-htr transcription.

## Proposal file

An outside producer, such as an LLM agent, hands its annotations for one document as a JSON file. This section is the one description of the format, and an edition states only its roles and producers. `docs/core/js/proposals.js` reads:

- `document`, the identifier of the document the file belongs to, compared when both the file and the open document provide one
- `producer` or `run`, whose `kind` and `model` the card names
- `proposals`, each with `id`, `text` as in the source, `element` and `attributes` as they belong into the opening tag, an optional `offset` or `range`, `context` with `before` and `after`, `occurrence`, `basis` as a list of `kind`, `id`, `label` and `source`, and `doubt`

A proposal is placed at its offsets when the text there is unchanged, else by context, else by occurrence. A supplied state outside `proposed`, `proposed-open`, `propose` and `needs_expert`, a reviewer, an attribute `resp` or an attribute outside the action of its element refuse the proposal, and `verdict: "reject"` skips it. `tools/proposals-from-copy.mjs` turns an annotated working copy into this format and refuses a copy whose transcription differs from the original. `teicrafter-proposals/0.2` is the declared format of the core ([session decision](project.md#decisions-of-the-session)). The target extends it by a proposal that sets attributes on an existing element, anchored by its `xml:id` where it has one, else by the text anchor together with the element name, and withdrawn when the tag of the element changes. The starting state only wraps.

An accepted proposal writes its markup with `@resp` pointing to two role declarations in `titleStmt`, the producer and the review. The SZD edition declares them as `resp-agent-annotation` and `resp-editor-review` in `source.review` (TC-PRO-01).

## Review log

Saving the review writes `<document>.pruefung.json` as a download, with the document identifier, the proposal file, the producer and each decision as accepted, rejected or edited with its time.

## Editor record and working state

The working state lives in the file. `revisionDesc/@status` holds `draft` or `approved`, a missing `revisionDesc` counts as `draft`, and the states between, checking and ready, are computed by the editor and not stored. Acceptance writes `status="approved"` and a dated `change` with `status="approved"` as one undoable transaction, creating `revisionDesc` as the last child of the header where it is missing. A save of a text changed since its acceptance writes `draft` back (TC-SAV-04). The status is read from the `revisionDesc` child of the first `teiHeader` in the TEI namespace, prefixed or not, by one rule in the scanner, the check worker and the browser parser.

The editor record names a pseudonymous editor. Each browser keeps a short code that its user enters under „Kürzel“, never a real name. With a code set, a save that changes the text declares it once as `respStmt` in `titleStmt` and adds one `change` with `@who` per editor and day, and an acceptance names the same `@who`. The identifier form `editor-<code>` and the declaration text are set in `source.editorRecord`. Browser storage holds only preferences, the code and the chosen view, under the storage key of the edition, and never document text.

## Document index

`data/index.json` lists per collection each document with `path`, `objectId`, `shelfmark`, `title`, `pages`, `open` (the number of places of open work) and `status` (the working state as the editor reads it). `tools/build-document-index.mjs` builds it from the working set and the files with the same functions the editor uses, and a browser case fails when the file is stale. The editor reads it for the document list instead of every file. `objectId` and `shelfmark` are fields of the SZD edition.

## Registers

The SZD edition holds its person and organisation registers as prebuilt JSON under `data/register/`, built by `tools/build-person-index.mjs` and `tools/build-organisation-index.mjs` from the indexes of Stefan Zweig Digital, with the source and licence in `data/register/NOTICE.md`. Reference forms, the person index as `#SZDPER.n`, GND URIs with `http://d-nb.info/gnd/`, places as GND and GeoNames in one `@ref` and organisations as GND or index URI, are set in `source.js` and are facts of that edition. The target declares a register by prefix, pattern and the order of its fields (TC-REG-01), and a register may also be any list of elements with `xml:id` that the edition names, in the document or beside it (TC-REG-02).

<a id="licence-boundary"></a>

## Source material and rights

Research data whose licence does not permit redistribution stays out of the repository. Every TEI file and register under `test/editions/szd/data` carries a notice with its source and licence, `data/NOTICE.md` for the example letter, `data/IMPORT.md` for the working set and `data/register/NOTICE.md` for the registers, all CC BY 4.0 per Stefan Zweig Digital. Their transcriptions are unreviewed machine output. The licence boundary of the frozen application, which the notices under `docs/` and `public/` cite, stands in its [data](frozen/application-data.md#source-material-and-rights).
