---
title: teiCrafter Knowledge Base Index
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Index
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/index
status: complete
created: 2026-05-27
updated: 2026-12-16
language: en
version: "0.23"
topics: ["[[TEI XML]]", "[[Knowledge Base]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, derivation, plan, variant-common-core, journal, journal-archive, converter-reference]
---

# teiCrafter Knowledge Base

This repository holds the knowledge about an editor core for TEI editions and the code of that core under [`core/`](../core/README.md), from which the tool of an edition is derived in a repository of its own. The top level of this folder describes the core. Two earlier states remain in the repository, the frozen application under `docs/`, published until version 1.0 of the core replaces it, and the paused library under `src/`, and their documents lie in [`frozen/`](#frozen-application-and-paused-library).

## Documents of the core

| Document | Owning question |
| --- | --- |
| [Project](project.md) | What is the core for, how broad is it, when is version 1.0 finished, who uses it and how, and which decisions are fixed? |
| [Specification](specification.md) | Which requirements does the core meet, which check shows it, and what is not part of version 1.0? |
| [Architecture](architecture.md) | With which concepts does the core work, how is it laid out, and where do library layer, editor state, save path, edition contract, workers and trust boundaries run? |
| [Data](data.md) | Which formats does the core read and write, from the canonical XML string to the document index? |
| [Design](design.md) | How does the interface of the core look and behave, and what did the maintainer ask of it? |
| [Testing](testing.md) | Which checks run today, what do they show, and where do the tests go? |
| [Derivation](derivation.md) | How is an edition set up on the core, how do its findings return, which trial editions test the breadth, and which derivations are observed? |
| [Plan](plan.md) | What comes next, how does a work package proceed, and which packages lead to version 1.0? |
| [Decision: one editor core](variant-common-core.md) | Why did the product change to the core, against which alternatives, and what was given up? |
| [Journal](journal.md) | What is open, and which triggers, decisions and reasons led to the present state? |
| [Journal archive](journal-archive.md) | Which full journal entries stand behind the condensed ones? |

## Frozen application and paused library

Each of these documents says in its first sentence which state it describes. They stay until their removal is decided ([specification](specification.md#open-decisions-of-the-core)).

| Document | Owning question |
| --- | --- |
| [Application project](frozen/application-project.md) | What does the frozen application promise, within which boundaries, in which vocabulary and on what evidence? |
| [Application data](frozen/application-data.md) | Which input, output, manifest, provenance, review and stand-off forms does the frozen application preserve or create? |
| [Application architecture](frozen/application-architecture.md) | How is the frozen application built, including the local SZD source mapping? |
| [Application design](frozen/application-design.md) | How does the interface of the frozen application expose structure, risk, provenance and review? |
| [Application testing](frozen/application-testing.md) | Which evidence supports each claim about the frozen application and the paused library? |
| [Application integration](frozen/application-integration.md) | Which contracts connect the frozen application to project repositories, schemas, images and model services? |
| [Application derivation](frozen/application-derivation.md) | How was a project version derived from the frozen application, and which coupling does it meet? |
| [Application worked examples](frozen/application-worked-examples.md) | How do editorial workflows exercise those contracts in the frozen application? |
| [Wenzelsbibel workspace](frozen/wenzelsbibel-workspace.md) | Which editorial models and cross-file conventions support the Wenzelsbibel workspace of the frozen application? |
| [Application plan](frozen/application-plan.md) | Which decisions, defects and dormant steps stay open in the frozen application and the paused library? |
| [Library specification](frozen/library-specification.md) | What does the paused library under `src/` require, and which key decisions led to the core? |
| [Library architecture](frozen/library-architecture.md) | How are the layers of the paused library built? |
| [Library views](frozen/library-views.md) | Which surfaces present a document in the paused library, on what comparison evidence? |
| [Converter reference](converter-reference.md) | Which frozen contract governs the SZD Page-JSON conversion lane? |

The converter reference stays at the top level, because notices under `docs/` and `public/` name its path and its relative links resolve from there.

## Documentation maintenance

This index owns the shared documentation schema version in its top-level `version` field. Other knowledge documents inherit it and omit that field. Change this version only when the shared document contract changes, such as required metadata or document functions. Content edits do not require a schema version change or edits to unrelated documents.

Frontmatter status describes document maturity. Consolidated reference documents use `complete`, documents still being built use `draft`, and the ongoing journal uses `active`. Neither value claims software release acceptance or scholarly ratification. The documents under `frozen/` use `archived`.

Each document's `updated` date records its latest substantive change. Git identifies the complete content revision. Nested `template.version` identifies the source template and changes only when adopting a different template version. The frozen SZD contract in [converter-reference.md](converter-reference.md) retains its independently owned top-level version.

The journal's `## Open` section, always present at its beginning, holds received deltas and decisions awaiting integration, and its empty state is `Nothing open.`. A journal entry records a processed delta's source, destination and outcome. Accepted requirements of the core belong in the [specification](specification.md), and its work in the [plan](plan.md). Current facts belong to their owning document, and history to the journal. The terms of the core, document, edition, presentation and text role, passage, mark, action, attribute rule and value editor, register, finding and open work, proposal, working state and acceptance, page and page image, and collection, are defined once in the [conceptual model](architecture.md#conceptual-model) and used in this sense throughout. Reports under `reports/` retain historical observations, and a follow-up is linked instead of rewriting an old failure as a pass. The [0.2.0 release scope](../reports/implementation-plan-0.2.0.md) belongs to the frozen application.

## Reading routes

For session re-entry, read [CLAUDE.md](../CLAUDE.md), this index, the `## Open` section of the journal and its newest entry, then the [plan](plan.md#next-steps). Check Git for the actual branch, revision and uncommitted changes before continuing. To set up an edition, read [derivation](derivation.md#setting-up-an-edition) and the [README of the core](../core/README.md). The checks of the core are described in [testing](testing.md) and run from `core/test/`. The [test guide](../test/README.md) and the [report index](../reports/README.md) concern the frozen application.

Repository knowledge uses standard Markdown. The browser source of the core lives in `core/docs/`, and that of the frozen application in `docs/`. `dist/` is generated build output of the frozen application. Rights-local editions remain external to the repository. Keep upstream documentation, licences and the frozen converter contract intact unless their actual source or contract changes.
