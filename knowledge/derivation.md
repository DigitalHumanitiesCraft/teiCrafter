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
updated: 2026-12-16
language: en
topics: ["[[TEI XML]]", "[[Software Architecture]]"]
related: [project, specification, architecture, data, plan, journal]
---

# Derivation of editions

This document describes how an edition is set up on the editor core, how what an edition misses flows back into the core, which trial editions test the [breadth of the core](project.md#breadth), and which derivations have been observed. How a project version was derived from the frozen application under `docs/`, and the coupling its generic code carries, stand in [application derivation](frozen/application-derivation.md).

## Overview

```text
teiCrafter
  docs/core/  editor core, the product, formed from szd-teiCrafter
  docs/edition/, docs/data/  the poem edition as the example
  test/editions/szd/  the SZD edition as the larger test edition

Editions on the core, each in a repository of its own
  szd-teiCrafter        takes over the core after version 0.2.0
  account book          trial edition, built by the operator from the guide
  language corpus       trial edition
  hersch-teiCrafter     after version 1.0

Separate editors, observed derivations
szd-teiCrafter                       standalone editor, one source configuration
     |
     | copies of the editor at a named commit
     +--> wenzelsbibel-teiCrafter    standalone editor, own configuration and modules
     +--> hersch-teiCrafter          standalone editor, local

What an edition misses returns to the core through ## Open of knowledge/journal.md.
```

## Setting up an edition

An edition repository holds a copy of the core with its version and hash list, its own edition folder and the page that loads both ([architecture](architecture.md#layout-of-the-core)). The edition changes only its folder, and a new core version replaces the copy as a whole (TC-EDN-01, TC-EDN-06). The runnable tree lies inside `docs/` of the edition repository ([layout](architecture.md#layout-of-the-core)).

The adaptation contract gives someone who adapts the core four things.

- An agent instruction that says where edition specifics belong and which files of the core are not changed, and the guide for building one's own editor that version 1.0 requires ([plan](plan.md#version-020)).
- The edition folder as the only place of adaptation.
- A check that runs in a short time on a clean checkout without private data and shows that the editor still saves byte-exactly.
- A small test edition with freely licensed data whose provenance is marked. It serves the checks and is not presented on the public page. The worked example for people is the SZD edition in its own repository.

The contract is not reached yet. In the starting state the edition is the module `source.js` and the folder `data/` inside the core ([data](data.md#edition-folder)), and step 1 of [version 0.2.0](plan.md#version-020) separates them. The Hersch editor had to change several modules outside its configuration, and the Wenzelsbibel editor replaced or removed parts of the copied code that the SZD editor still needs.

## Feedback into the core

Someone who builds an editor for a set of texts and works with it returns what was missing to the core. Every place where a derivation has to change a core file is recorded with its reason and ends as one of four results:

- a correction of the guide
- a slot of the edition module, for a need that more than one kind of material can have
- a correction of the core
- a recorded rejection with its reason

A special case for one edition does not enter the core. A finding from an edition repository reaches this repository as an item in `## Open` of the [journal](journal.md#open), and a generic mechanism is built in the core under `core/`. A setting enters version 1.0 only when one of its editions uses it ([specification](specification.md#edition-contract)).

## Trial editions

An account book and a language corpus are set up as editions without rebuilding the core for them ([project](project.md#completion-of-version-10)). They put demands on the model that letters do not, and the [conceptual model](architecture.md#conceptual-model) is drawn with them in view. The facts below were read on 2026-12-16 ([report](../reports/core-model-inventory-2026-12-16.md#datasets)).

### Account book

The operator builds an editor for the Laban Morey Wheaton Day Book in person, as a user with a coding agent and the guide, in an evaluation phase ([project](project.md#the-account-book-trial)). The operator took part in the DEPCHA project (Digital Edition Publishing Cooperative for Historical Accounts), which published it, and knows its TEI. The developers of the core do not build this edition beforehand, and the packages that prepare the trial are built against small fixtures of their own and the dry-run material ([plan](plan.md#version-020)).

- The day book is four TEI files of the order of a megabyte each, with CRLF line endings. Each carries a large header with a person register, a commodity taxonomy and unit definitions.
- The body is tables whose rows are bookings and whose cells hold a name, a date or a measure. The meaning of a row or cell stands in `@ana` with the prefix `bk:`, and commodities, units and quantities in `@commodity`, `@unit` and `@quantity`. Persons are referenced to the register inside the same file.
- Some references point to nothing in the file, among them account numbers in `cell/@corresp` and a unit `_`.
- The page images are local JPEG files, with no IIIF service.
- The context file of the collection and the DEPCHA imprint state CC BY 4.0, and the TEI files state no licence of their own. The rights of the scans, which come from the holding library, are not stated, and the trial clarifies them before an image is shown publicly.
- How totals relate to their rows is an open question of the trial. A naive rule that compares each amount with the money of the rows since the previous amount in the same table matched only a minority of cases, so the rule has to be established with someone who knows the source.

The trial observes where the guide or the agent got stuck, which wishes became configuration, which needed a change of the core, whether saving changed only the edits, and whether the result serves the work. Each observation ends as one of the four results under [feedback into the core](#feedback-into-the-core).

An earlier dry run by an uninvolved agent uses `jafd_1896.xml` of the Jane Addams Financial Documents, also published by DEPCHA under CC BY 4.0, so that the operator's trial stays unspoilt. It follows the same encoding on a small scale, with tables, a header with persons, taxonomy and units, and `measure` for money, and it has no facsimile.

### Language corpus

The trial uses the session of the Israeli parliament of 2024-04-02 from ParlaMint 5.0, whose record and files state CC BY 4.0. An uninvolved agent sets the edition up from the guide, and three edits are fixed beforehand, a corrected lemma, a corrected part of speech and a name across several words. The session file holds one `text`. Every word is a `w` with lemma, part of speech, morphology and `@join`, some `w` nest inside others, names wrap several `w`, and the text runs right to left. The root file of the corpus is a `teiCorpus` that includes the session files by `xi:include`, and the trial does not use it. The corpus has no page images, so the facsimile check does not apply. An English novel of the ELTeC collection, of the order of two megabytes, is the size case.

## Invariants of the observed editors

The SZD, Wenzelsbibel and Hersch editors hold these properties, and the core keeps them.

- The raw XML string is canonical, and saving keeps every byte outside deliberate edits, including the line endings of the opened file.
- Text leaves a CodeMirror editor through `state.sliceDoc()` and never through `doc.toString()`, which joins lines with LF.
- The editor runs in the browser without a backend, without a runtime CDN and without an API key in the client. Network calls go to the image service of the opened document and, on request, to authority services.
- Schema validation runs locally with libxml2-wasm against the pinned TEI P5 4.11.0 TEI All in RELAX NG.
- Edition specifics stay out of the generic modules.
- Research data whose licence does not permit redistribution stays out of the repository.

All three save in every state, run without a build step and use a German interface. The core follows them on the save gate and the build regime and ships English and German labels ([project](project.md#fixed-decisions)).

## Traps a derivation meets

- CodeMirror counts a CRLF as one position and joins lines with LF, so offsets and saved text pass through the conversion between parse offsets and editor positions ([architecture](architecture.md#editor-state-and-positions)).
- Git text normalisation of research data rewrites a partner's CRLF file on commit although nobody edited it. An edition exempts its data from line-ending conversion.
- The base styles of CodeMirror sit outside the cascade layers, so editor colours belong in an `EditorView.theme` on the design tokens ([design](design.md#design-system)).
- A delayed check that fires after a save can overwrite the save confirmation, so saving runs the pending check first.
- A surname-only GND query ranks the intended person low, so a register of the edition comes first where one exists.

## Case register

The start page's gallery Editions built on teiCrafter renders `docs/data/derivations.json`. Its `caseAnchor` fields identify headings in this document, among them [Overview](#overview) for the frozen application. The [derivations proof](../test/proofs/derivations_check.mjs) checks those anchors and the local targets of configured launch links and licence notices. The entries record the forms observed when the cases were registered and are no statement of their current repository or deployment state. They belong to the gallery of the frozen application, which left the current state, and describe no part of the core.

### Wenzelsbibel, standalone editor

- Origin: the Wenzelsbibel editor began as a Git fork of this repository. Since 2026-11-06 its repository starts from a copy of the szd-teiCrafter editor at a named commit and shares no Git history with this repository. The history of the former fork was not carried over.
- Taken over from the SZD editor: the static application without a build step, the CodeMirror source and text views, byte-exact saving into the clone, background validation, the working state in `revisionDesc` and the facsimile viewer. From this repository it uses the pinned TEI All and the vendored validation runtime, and it copies the scanner of the core at the commit that added it, `cf5a6fc`.
- Own zones: its knowledge base, its source configuration and action register, the word model of the codex, book files with companion documents, the project Schematron with an editing and a review phase, and its edition data, which stay private.
- Departures from the frozen application: German interface labels, no model proposals, register links set inline on the words, and saving in every state with the check results shown in the working state. The workspace under `docs/js/projects/wenzelsbibel/` of the frozen application is not used by that editor ([Wenzelsbibel workspace](frozen/wenzelsbibel-workspace.md)).
- Why: the edition team decides the data model and acceptance for its edition and can change a static application with a text editor. A core shared with the SZD editor is not maintained, so generalisations made there do not reach the SZD editor or this repository by themselves. It stays a separate product that can take over the [library layer](architecture.md#library-layer).
- Source of truth: its `knowledge/specification.md` (decision Core from szd-teiCrafter) and `knowledge/integration.md`.

### teiCrafter SZD, standalone editor

- Origin: a standalone editor for freely licensed Stefan Zweig Digital documents, in a public repository with its own published site. The gallery of the frozen application describes the case without a launch link, because it links only pages of this site. The page of the core will link to it as its first listed edition ([project](project.md#public-page)). Its commit `2db102b` is the starting state of the core. See the [publication decision](frozen/application-plan.md#operator-decisions-from-the-workshop-audit).
- Taken over from the frozen application: libxml2-wasm 0.7.1 and the TEI P5 4.11.0 `tei_all.rng`, byte-identical to its copy; CodeMirror 6, bundled once with esbuild into a vendored module; OpenSeadragon; the byte-fidelity rule and the lessons on `sliceDoc`, editor theming and the pending check before save. No module of `docs/js/editor/` or `src/` is copied. Its modules for editor, TEI facts, IIIF resolution, viewer, validation, split, person register and GND search are its own, and `js/source.js` holds the IIIF manifest rule, the element suggestions, the HTR marker actions and the person index with its reference forms (ADR-002, ADR-003).
- Recorded departures: the editor saved independently of schema validity, used auto-closing tags and ran validation on the main thread. It was served without a build step, its interface was German, and editor and research data were kept together in Git. Its register linked persons to the Stefan Zweig Digital person index with the GND as fallback.
- Why: project partners should run and host the editor without a toolchain, interrupted work belongs in the repository, where Git keeps it, and visibility rather than a gate keeps unfinished and finished files apart (operator, 2026-10-30). One source configuration per edition was meant to let another edition derive its editor by replacing one file (ADR-002, ADR-009).
- Observations: the edition specifics, including the person index added later, stayed confined to the source configuration through the review rounds of 2026-10-30. A useful edition editor can be built from a small set of modules without the projection and workspace clusters of the frozen application. A further editor, `hersch-teiCrafter` for the Jeanne Hersch writings of the Zentralbibliothek Zürich, derives from this standalone editor and changed several of its modules beside the source configuration. It is local, without a remote, and its data stay outside the repository for rights reasons. It is not registered as a separate case, because it repeats the standalone form.
- Source of truth: its `knowledge/specification.md`, ADR-001 to ADR-018, and its `knowledge/plan.md`.
