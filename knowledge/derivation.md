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
updated: 2026-12-22
language: en
topics: ["[[TEI XML]]", "[[Software Architecture]]"]
related: [project, specification, architecture, data, plan, journal, variant-common-core]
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
  wenzelsbibel-teiCrafter   an edition of the core (operator, 2026-12-17)
  account book              trial edition, set up from the guide and not kept
  language corpus           trial edition
  hersch-teiCrafter         after version 1.0

Separate editor, copied from the SZD editor
  hersch-teiCrafter         local, until it takes over the core
```

## Setting up an edition

An edition repository holds an unchanged copy of `docs/core/` and `docs/editor.html` as its `docs/index.html`, beside its own `docs/edition/` and `docs/data/`, and changes only its own folders (TC-EDN-01). The [guide](../guide.md) leads a project from sources and annotation rules to a tested editor, and project knowledge follows `template/knowledge/`. The technical contract is the [edition contract](architecture.md#edition-contract), and the files are described in [data](data.md#edition-folder). A project schema is the RELAX NG generated from the project's ODD, named in the slot `schemas` with TEI All as fallback (TC-VAL-02). It must be one self-contained file because the validation worker parses it from a string without a base address and cannot resolve `include` or `externalRef`.

The editor reports slot problems before starting. For offline verification, `tools/check-edition.mjs` ([AGENTS.md](../AGENTS.md#commands)) checks the core copy against its hash list and boundary, validates the slots, checks the registry against the edition schema and bidirectionally against `knowledge/annotation.md`, and checks the document index against the files. `npm run unit` runs it on the example edition, the SZD edition, and planted faults.

## Taking over a newer core

Run `node tools/update-core.mjs TARGET --dry-run` before updating an edition. When the files and the manifest already match the source, both the preview and the update report that no write is needed. Two copies of the same development version can still differ, so compare the files even if the version numbers agree.

An edition takes a new version by replacing its `docs/core/` as a whole and changing nothing in it (TC-EDN-06), as step 10 of the [guide](../guide.md#10-take-over-a-newer-core) describes. `tools/update-core.mjs` ([AGENTS.md](../AGENTS.md#commands)), run from a clone of the newer version, compares the copy with every state its claimed version had in the Git history of the clone, because a changed copy can rewrite its own hash list. A changed, missing or added core file stops it before anything is written, and such a change is a correction that belongs in this repository first. Without a Git history the tool compares the copy with its own list and says that this comparison is weaker. A slot the new core no longer accepts is named when the editor starts and by the check of the edition. `VERSION.json` names the version without the commit it was built from.

## Feedback into the core

Every place where a derivation has to change a core file is recorded with its reason and ends as one of four results:

- a correction of the guide
- a slot of the edition, for a need that more than one kind of material can have
- a correction of the core
- a recorded rejection with its reason

A special case for one edition does not enter the core. A finding from an edition repository reaches this repository as an item in `## Open` of the [journal](journal.md#open), and the change is made here ([changing the core](architecture.md#changing-the-core)). A setting enters version 1.0 only when one of its editions uses it ([specification](specification.md#edition-contract)).

### Checking a revision across editions

Start with one occurrence and predict the smallest change in the saved files. Use another occurrence of the same word or register entry as a control. These checks distinguish what the editor can preserve from what an edition needs to decide.

- **Identification.** In the [reviewed letter](../test/evidence/review/o_szd.1222/), compare the place names Nizza and Nice. Withdrawing one authority link at Nizza should preserve the span, the other link and the occurrence at Nice. Removing the last link and removing the markup are separate operations. A remaining link can pass a presence check even if it came from the disputed source. Check the proposal history before inferring independent support.
- **Image evidence.** Follow the text to the image and back at the precision the edition promises. A page, a line zone and an annotation about an image are distinct. Repeat with a missing target and with a zone shared by two lines. The previous line must not light up and a shared target cannot determine a unique return position. A successful round trip still requires visual comparison with the scan. See the [zone cases](../test/browser/facsimile-zones.test.mjs).
- **Recovery.** Select the second of two identical words, switch views, then leave and return with a draft. Check the document version, occurrence and unsaved change together. Reopen the exported files independently and compare the intended change and untouched companions. A download request alone cannot establish that the copy was saved.

Record which part was tested in the editor, which was simulated and which still needs editorial judgement. An absent identifier alone cannot distinguish a withdrawn identification from one never made.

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

The provenance of the three editors that preceded the core is recorded in [variant-common-core](variant-common-core.md#why-the-product-changed). Below is their current status and acceptance state against the core.

### teiCrafter SZD

The editor for freely licensed Stefan Zweig Digital documents lives at [DigitalHumanitiesCraft/szd-teiCrafter](https://github.com/DigitalHumanitiesCraft/szd-teiCrafter) and also serves as the SZD test edition in this repository. Its commit `2db102b` is the starting state of the core. Since 2026-12-17 it runs on a copy of the core, whose version its `docs/core/VERSION.json` names, while its [takeover](plan.md#takeover-by-szd-teicrafter) is not yet complete. Its own `knowledge/specification.md`, ADR-001 to ADR-018, and `knowledge/plan.md` remain its source of truth. The [core README](../docs/core/README.md#provenance) cannot name that repository because the structure check refuses edition names in core files.

### Wenzelsbibel

The operator decided on 2026-12-17 that `wenzelsbibel-teiCrafter` moves onto the core and drops its copied editor code ([journal](journal.md#entries), [fixed decisions](project.md#fixed-decisions)). To cover what the edition needs without project-specific core code, the core gained general slots (each exercised by a second test or trial edition here) for passages of complete elements, manuscript layout, external documents and image services, project rules, companion documents, per-division working state, passage navigation, opened folders, words, stand-off apparatus, and a writable register ([changelog](../CHANGELOG.md), [specification](specification.md#requirements-of-the-core)).

The abilities added on 2026-12-22 for later needs of editions stand in the [specification](specification.md#requirements-of-the-core).

The edition repository holds an unchanged copy of `docs/core/` and its slots in `docs/edition/edition.js`. The criterion of the move was that unedited and edited book saves in the core produce the same bytes as the earlier editor at its named baseline commit, subject to the [known deviations](specification.md#known-deviations). The journal of the edition records that saves stayed identical in this comparison, which covers the core of that day and no later state. The edition team retains its data model, acceptance, and knowledge base as source of truth.

### hersch-teiCrafter

The editor for the Jeanne Hersch writings of the Zentralbibliothek Zürich remains a separate local editor until after version 1.0 and keeps its data outside the repository for rights reasons.
