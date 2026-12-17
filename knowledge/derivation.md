---
title: Derivation of editions
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Integration
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/integration
status: active
created: 2026-10-30
updated: 2026-12-17
language: en
topics: ["[[TEI XML]]", "[[Software Architecture]]"]
related: [project, specification, architecture, data, plan, journal]
---

# Derivation of editions

This document describes how an edition is set up on the core, how it takes over a newer core, how what it misses returns to the core, which trial editions test the [breadth of the core](project.md#breadth), and which derivations have been observed.

## Overview

```text
teiCrafter
  docs/core/                 editor core
  docs/edition/, docs/data/  the example edition
  test/editions/szd/         the SZD edition as the larger test edition
  template/knowledge/        the knowledge skeleton of an edition project

Editions on the core, each in a repository of its own
  szd-teiCrafter            runs on a copy of the core since 2026-12-17
  wenzelsbibel-teiCrafter   moves onto the core (operator, 2026-12-17)
  account book              trial edition, set up from the guide and not kept
  language corpus           trial edition
  hersch-teiCrafter         after version 1.0

Separate editors, copied from the SZD editor
  wenzelsbibel-teiCrafter   its present editor, until the move is accepted
  hersch-teiCrafter         local, until it takes over the core
```

## Setting up an edition

An edition repository holds a copy of `docs/core/` and the stub `docs/editor.html` as its `docs/index.html`, both unchanged, beside its own `docs/edition/` and `docs/data/`, and it changes only its own folders (TC-EDN-01). The [guide](../guide.md) leads a project through the setup, from its sources and annotation rules to a tested editor, and the knowledge a project writes about its texts follows the skeleton under `template/knowledge/`. The technical contract is the [edition contract](architecture.md#edition-contract), and the files are described in [data](data.md#edition-folder). A project schema is the RELAX NG generated from the project's ODD, named in the slot `schemas` with TEI All as fallback (TC-VAL-02). It is one self-contained file. The validation worker parses it from a string without a base address, so an `include` or `externalRef` is not resolved, and a schema that uses them is flattened into one file first.

The editor names the problems of an edition slot by slot before it starts. `node tools/check-edition.mjs DIR`, run from a clone of this repository, checks an edition repository with one command and exits with 1 on a problem. It checks the copy of the core against its hash list and boundary, the slots, the registry against the schema of the edition, the entries of `knowledge/annotation.md` against the registry in both directions by key, attribute, allowed value and register, and the document index against the documents. Without an annotation document it says so and fails only with `--require-annotation`. `npm run unit` runs it on the example and the SZD edition and on planted faults.

## Taking over a newer core

An edition takes a new version by replacing its `docs/core/` as a whole and changing nothing in it (TC-EDN-06), as step 10 of the [guide](../guide.md#10-take-over-a-newer-core) describes. `node tools/update-core.mjs <edition repository>`, run from a clone of the newer version, compares the copy with every state its claimed version had in the Git history of the clone, because a changed copy can rewrite its own hash list. A changed, missing or added core file stops it before anything is written, and such a change is a correction that belongs in this repository first. Without a Git history the tool compares the copy with its own list and says that this comparison is weaker. A slot the new core no longer accepts is named when the editor starts and by the check of the edition. `VERSION.json` names the version without the commit it was built from.

## Feedback into the core

Every place where a derivation has to change a core file is recorded with its reason and ends as one of four results:

- a correction of the guide
- a slot of the edition, for a need that more than one kind of material can have
- a correction of the core
- a recorded rejection with its reason

A special case for one edition does not enter the core. A finding from an edition repository reaches this repository as an item in `## Open` of the [journal](journal.md#open), and the change is made here ([changing the core](architecture.md#changing-the-core)). A setting enters version 1.0 only when one of its editions uses it ([specification](specification.md#edition-contract)).

## Trial editions

An account book and a language corpus are set up as editions without rebuilding the core for them ([project](project.md#completion-of-version-10)). They put demands on the model that letters do not. The facts below were read on 2026-12-16 ([report](../reports/core-model-inventory-2026-12-16.md#datasets)).

### Account book

Two editions of account books were set up from the guide, one by the operator with a coding agent of another provider and one by an agent that did not know the repository, both with the core copy unchanged. They served the trial and are not kept in this repository. What the material asks of the core holds beyond account books.

- The unit of the material can run over several lines of the transcription, as a booking over several rows. An attribute holds for one element, so the unit needs an element of its own. The guide asks first what one unit is.
- Elements that stand in the text from the start, such as rows and cells, need attributes without a new element around anything (TC-EDT-13).
- A mark stands wholly in one cell, and the editor says why a selection over several cells cannot be marked (TC-EDT-05).
- Persons, units and taxonomies stand in the header of the same file, so a register is read from any list of elements with `xml:id` (TC-REG-02). A panel for editing such a header is left to the edition that needs it.
- One element serves several kinds of mark told apart by an attribute such as `@ana`, so an entry names fixed values and a mark carries `data-action` for a look of its own.
- Page images lie beside the document as files, without an IIIF service (TC-FAC-01, TC-FAC-02).
- Whether totals match their rows follows a rule of the single source and belongs to the edition.

### Language corpus

The trial uses the session of the Israeli parliament of 2024-04-02 from ParlaMint 5.0, whose record and files state CC BY 4.0. An uninvolved agent sets the edition up from the guide and makes three edits fixed beforehand, a corrected lemma, a corrected part of speech and a name across several words. Every word is a `w` with lemma, part of speech, morphology and `@join`, some `w` nest inside others, names wrap several `w`, and the text runs right to left. The corpus has no page images. An English novel of the ELTeC collection, of the order of two megabytes, is the size case.

A trial observes where the guide or the agent got stuck, which wishes became configuration, which needed a change of the core, whether saving changed only the edits, and whether the result serves the work.

## Invariants of the observed editors

The SZD, Wenzelsbibel and Hersch editors hold these properties, and the core keeps them.

- The raw XML string is canonical, and saving keeps every byte outside deliberate edits, including line endings.
- The editor runs in the browser without a backend, a runtime CDN or an API key. Network calls go to the image service of the open document and, on request, to authority services.
- Schema validation runs locally with libxml2-wasm against the pinned TEI All.
- Edition specifics stay out of the generic modules.
- Research data whose licence does not permit redistribution stays out of the repository.

All three save in every state, run without a build step and use a German interface.

## Traps a derivation meets

- CodeMirror counts a CRLF as one position and joins lines with LF ([editor state and positions](architecture.md#editor-state-and-positions)).
- Git line-ending normalisation rewrites a CRLF file of the edition on commit although nobody edited it. An edition exempts its documents from line-ending conversion in `.gitattributes`, as this repository does for the SZD test edition.
- The base styles of CodeMirror sit outside the cascade layers, so editor colours belong in an `EditorView.theme` on the design tokens ([design](design.md#design-system)).
- A delayed check that fires after a save can overwrite the save confirmation, so saving runs the pending check first.
- A surname-only GND query ranks the intended person low, so a register of the edition comes first where one exists.

<a id="case-register"></a>

## Observed derivations

The SZD editor is the starting state of the core, and two editors were derived from it before the core existed. The SZD editor now runs on a copy of the core, the Wenzelsbibel becomes an edition of it, and the Hersch editor stays separate until after version 1.0. What their own code did before a move onto the core is no statement about the core. The gallery of derivations on the start page of the frozen application left the current state with it.

### Wenzelsbibel

The operator decided on 2026-12-17 that wenzelsbibel-teiCrafter becomes an edition of this core and keeps no code of the SZD editor it was copied from ([journal](journal.md#2026-12-17--decided--the-wenzelsbibel-becomes-an-edition-of-the-core), [fixed decisions](project.md#fixed-decisions)). A comparison of its editor with the core found that the core covered the generic layer, from opening and byte-exact saving to validation and acceptance, and none of what defines the edition. The core therefore gained general slots, each with a second user among the trial and test editions of this repository, for passages of complete elements, the layout of a manuscript, other documents and their images, project rules, companion documents, a working state per division, going to a passage, opened folders, words, a stand-off apparatus and a register the person writes. The [changelog](../CHANGELOG.md) lists them under Unreleased, and the [specification](specification.md#requirements-of-the-core) states each with its acceptance.

The move is made in the repository of the edition, which takes `docs/core/` as an unchanged copy and fills `docs/edition/edition.js` with the slot values the packages reported. It is accepted when a save of an unedited and of an edited book in the core gives the same bytes as the present editor of the edition, at a commit of that editor the repository of the edition names. Where the core departs from that editor, the [known deviations](specification.md#known-deviations-of-the-starting-state) say so. The team of the edition keeps its data model and its acceptance, and its own knowledge base is the source of truth for the edition.

The present editor was a Git fork of this repository until 2026-11-06 and since then a copy of the szd-teiCrafter editor, made at a commit its own repository records and without shared Git history. It copies the scanner of the core at commit `cf5a6fc`.

### teiCrafter SZD

- It is the editor of freely licensed Stefan Zweig Digital documents with its own published site. Its commit `2db102b` is the starting state of the core, and its edition is the SZD test edition of this repository. Since 2026-12-17 it runs on a copy of the core, whose version its `docs/core/VERSION.json` names, and the [takeover](plan.md#takeover-by-szd-teicrafter) is not yet complete.
- Its repository is [DigitalHumanitiesCraft/szd-teiCrafter](https://github.com/DigitalHumanitiesCraft/szd-teiCrafter). The [core README](../docs/core/README.md#provenance) cannot name that repository, because the structure check refuses the name of an edition in every file of the core.
- From the frozen application it took over libxml2-wasm 0.7.1 and TEI P5 4.11.0 `tei_all.rng`, CodeMirror 6 bundled once with esbuild, OpenSeadragon, the byte-fidelity rule and the lessons on `sliceDoc`, editor theming and the pending check before save.
- It was built so that project partners run and host the editor without a toolchain, interrupted work stays in the repository where Git keeps it, and visibility instead of a gate keeps unfinished and finished files apart (operator, 2026-10-30).
- The edition specifics stayed confined to one configuration file through the review rounds of 2026-10-30, and a useful editor was built from a small set of modules. `hersch-teiCrafter`, for the Jeanne Hersch writings of the Zentralbibliothek Zürich, derives from it, changed several of its modules beside the configuration, and keeps its data outside the repository for rights reasons.
- Its `knowledge/specification.md`, ADR-001 to ADR-018 and its `knowledge/plan.md` are the source of truth.
