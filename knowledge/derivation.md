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

This document describes how an edition is set up on the core, how it takes over a newer core, how what it misses returns to the core, which trial editions test the [breadth of the core](project.md#breadth), and which derivations have been observed. The derivation of project versions from the frozen application stands in [application derivation](frozen/application-derivation.md).

## Overview

```text
teiCrafter
  docs/core/                 editor core
  docs/edition/, docs/data/  the example edition
  test/editions/szd/         the SZD edition as the larger test edition
  template/knowledge/        the knowledge skeleton of an edition project

Editions on the core, each in a repository of its own
  szd-teiCrafter        runs on the core of version 0.2.0
  account book          trial edition, built by the operator from the guide
  language corpus       trial edition
  hersch-teiCrafter     after version 1.0

Separate editors, copied from the SZD editor at a named commit
  wenzelsbibel-teiCrafter    own configuration and modules
  hersch-teiCrafter          local, until it takes over the core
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

The operator builds an editor for the Laban Morey Wheaton Day Book in person, as a user with a coding agent and the guide ([project](project.md#the-account-book-trial)). It was published by the DEPCHA project (Digital Edition Publishing Cooperative for Historical Accounts), whose TEI the operator knows. The developers of the core do not build this edition beforehand.

- The day book is four TEI files of the order of a megabyte each, with CRLF line endings. Each carries a large header with a person register, a commodity taxonomy and unit definitions.
- The body is tables whose rows are bookings and whose cells hold a name, a date or a measure. The meaning of a row or cell stands in `@ana` with the prefix `bk:`, and commodities, units and quantities in `@commodity`, `@unit` and `@quantity`. Persons are referenced to the register inside the same file.
- Some references point to nothing in the file, among them account numbers in `cell/@corresp` and a unit `_`.
- The page images are local JPEG files, with no IIIF service.
- The context file of the collection and the DEPCHA imprint state CC BY 4.0, and the TEI files state no licence of their own. The rights of the scans are not stated and are clarified before an image is shown publicly.
- How totals relate to their rows is open. A naive rule that compares each amount with the rows since the previous amount matched only a minority of cases, so the rule is established with someone who knows the source.

On 2026-12-16 the operator had a coding agent of another provider build the Wheaton editor from the guide. The agent converted both volumes into valid TEI without losing a character and set up a registry after the bookkeeping vocabulary of DEPCHA with persons, commodities, services, money, transactions, debit, credit and dates, with the core copy unchanged. Its report and the operator's own recording named these needs.

- Each line of the transcription became a row, so an entry over several rows could not be marked as one transaction. The guide now asks first what one unit of the material is.
- An attribute set on the enclosing structural element, such as `ana` on the row at the caret, beside wrapping a selection. Proposed for after version 0.2.0 ([plan](plan.md#after-version-020)).
- A panel for the header of the edition, with units, taxonomy and persons. Proposed for after version 0.2.0.
- A look of its own for one kind of mark, now given by `data-action` and a stylesheet of the edition, an edition's own `index.html` served by `test/serve.mjs`, a day named alone completed from the date before it, and a note in the guide that a reference `#ID` needs an element with that `xml:id` in the same file. These went into version 0.2.0.
- A selection over several cells cannot be marked, and the editor now says why. The tidier list of authority results and the feedback for a search without a hit went into version 0.2.0 as well.

An earlier dry run by an uninvolved agent uses `jafd_1896.xml` of the Jane Addams Financial Documents, also published by DEPCHA under CC BY 4.0, so that the operator's trial stays unspoilt. It follows the same encoding on a small scale and has no facsimile.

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

Two editors were derived from the SZD editor before the core existed. They are separate products and describe no part of the core. The gallery of derivations on the start page of the frozen application left the current state with it.

### Wenzelsbibel, standalone editor

- It was a Git fork of this repository until 2026-11-06 and is since then a copy of the szd-teiCrafter editor at a named commit without shared Git history.
- It took over the static application without a build step, the source and text views, byte-exact saving into the clone, background validation, the working state in `revisionDesc` and the facsimile viewer. It copies the scanner of the core at commit `cf5a6fc`.
- Its own parts are its knowledge base, configuration and action register, the word model of the codex, book files with companion documents, a project Schematron with an editing and a review phase, and private edition data.
- It has no model proposals and sets register links inline on the words.
- It stays separate because its team decides the data model and acceptance and changes a static application itself, and its project decided not to maintain a core shared with the SZD editor. It can take over the [library layer](architecture.md#library-layer).
- Its `knowledge/specification.md` and `knowledge/integration.md` are the source of truth.

### teiCrafter SZD, standalone editor

- It is a standalone editor for freely licensed Stefan Zweig Digital documents with its own published site. Its commit `2db102b` is the starting state of the core, and its edition is the SZD test edition of this repository.
- Its repository is [DigitalHumanitiesCraft/szd-teiCrafter](https://github.com/DigitalHumanitiesCraft/szd-teiCrafter). The [core README](../docs/core/README.md#provenance) cannot name that repository, because the structure check refuses the name of an edition in every file of the core.
- From the frozen application it took over libxml2-wasm 0.7.1 and TEI P5 4.11.0 `tei_all.rng`, CodeMirror 6 bundled once with esbuild, OpenSeadragon, the byte-fidelity rule and the lessons on `sliceDoc`, editor theming and the pending check before save.
- It was built so that project partners run and host the editor without a toolchain, interrupted work stays in the repository where Git keeps it, and visibility instead of a gate keeps unfinished and finished files apart (operator, 2026-10-30).
- The edition specifics stayed confined to one configuration file through the review rounds of 2026-10-30, and a useful editor was built from a small set of modules. `hersch-teiCrafter`, for the Jeanne Hersch writings of the Zentralbibliothek Zürich, derives from it, changed several of its modules beside the configuration, and keeps its data outside the repository for rights reasons.
- Its `knowledge/specification.md`, ADR-001 to ADR-018 and its `knowledge/plan.md` are the source of truth.
