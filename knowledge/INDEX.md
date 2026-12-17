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
updated: 2026-12-17
language: en
version: "0.23"
topics: ["[[TEI XML]]", "[[Knowledge Base]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, derivation, plan, variant-common-core, journal, journal-archive, converter-reference]
---

# teiCrafter Knowledge Base

This folder describes the editor core under `docs/core/`: how it works, why it is built as it is, how it is adapted, changed and tested, and where its limits lie. It is written for developers and for coding agents. The knowledge a project keeps about its own texts is of another kind, and its skeleton lies under [`template/knowledge/`](../template/knowledge/INDEX.md), with a filled example for the example poem under `template/example/knowledge/`. A project that only builds its editor starts with the [guide](../guide.md).

## Documents of the core

| Document | Owning question |
| --- | --- |
| [Project](project.md) | What is the core for, how broad is it, when is version 1.0 finished, who uses it, and which decisions are fixed? |
| [Specification](specification.md) | Which requirements does the core meet, which check shows it, what is not part of version 1.0, and where does the present code deviate? |
| [Architecture](architecture.md) | With which concepts does the core work, which technologies does it use and why, how is it laid out, where do edition contract, save path, workers and trust boundaries run, and how is the core changed? |
| [Data](data.md) | Which files does the core read and write, from the canonical XML string to the document index? |
| [Design](design.md) | How does the interface look and behave, and what did the operator ask of it? |
| [Testing](testing.md) | Which checks run, how is a test added, and what is not checked? |
| [Derivation](derivation.md) | How is an edition set up and given a newer core, how do its findings return, which trial editions test the breadth, and which derivations were observed? |
| [Plan](plan.md) | Where does the work stand, how does a work package proceed, and what leads to version 1.0? |
| [Decision: one editor core](variant-common-core.md) | Why did the product change to the core, against which alternatives, and what was given up? |
| [Journal](journal.md) | What is open, and which decisions and reasons led to the present state? |
| [Journal archive](journal-archive.md) | Which full journal entries stand behind the condensed ones? |

## Reading routes

- How the core works stands in the [conceptual model](architecture.md#conceptual-model), the [layout](architecture.md#layout-of-the-core) and the [edition contract](architecture.md#edition-contract).
- The technologies and the reasons for them stand in the [architecture](architecture.md#technologies-and-why).
- An edition adapts the core by the [guide](../guide.md), the [edition contract](architecture.md#edition-contract) and the files described in [data](data.md#edition-folder).
- The core is changed and extended by the rules of [changing the core](architecture.md#changing-the-core) and the procedure of a [work package](plan.md#how-a-work-package-proceeds).
- The checks and how a test is added stand in [testing](testing.md).
- What changed for an edition from one version to the next stands in the [changelog](../CHANGELOG.md), with the changes of the edition contract apart.
- An edition takes over a newer core as [derivation](derivation.md#taking-over-a-newer-core) describes.
- The limits of the core are what is [not part of version 1.0](specification.md#not-part-of-version-10), the [known deviations](specification.md#known-deviations-of-the-starting-state) and what is [not checked](testing.md#not-checked-today).
- A session re-enters through [CLAUDE.md](../CLAUDE.md), this index, `## Open` and the newest entry of the [journal](journal.md), and the [state](plan.md#state). Git shows the actual branch, revision and uncommitted changes.

## Frozen application and paused library

Each of these documents says in its first sentence which state it describes. The code they describe has left the current state, and commit `0c0922a` is the last that holds it whole, so a path they name is read at that commit. They stay until their removal is decided ([plan](plan.md#decisions-needed-later)), and their links to removed files are read at that commit too.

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
| [Converter reference](converter-reference.md) | Which contract governed the SZD Page-JSON conversion lane of the frozen application, kept as a historical document? |

The converter reference stays at the top level, because notices of the frozen application named its path. Its generator and Python port left this repository with the frozen application, so the paths it names stand as plain text and are read at commit `0c0922a`.

## Documentation maintenance

This index owns the shared documentation schema version in its top-level `version` field, and the other documents omit it. It changes only when the shared document contract changes, such as required metadata or document functions. Frontmatter status describes the maturity of a document: `complete` for consolidated reference documents, `draft` for documents still being built, `active` for those kept current as the work proceeds, and `archived` for the documents under `frozen/` and the converter reference. Neither value claims release acceptance or scholarly ratification. The `updated` date records the latest substantive change, and Git holds every revision. The historical SZD contract in [converter-reference.md](converter-reference.md) keeps its own version.

Each statement has one owning document. Requirements belong in the [specification](specification.md), their work in the [plan](plan.md), current facts in their owning document and history in the journal. The terms of the [conceptual model](architecture.md#conceptual-model) are defined there and used in that sense throughout. The person who decides on direction, acceptance and publication is called the operator. A slot is a place where an edition sets something, the check `predecessor` compares the bytes of fixed scripted edits with those of the SZD editor at commit `2db102b` ([specification](specification.md#mandatory-check)), and a trial edition is an edition set up to test the breadth of the core ([derivation](derivation.md#trial-editions)).

Reports under `reports/` keep dated observations, most of them on the frozen application ([report index](../reports/README.md)). A follow-up is linked instead of rewriting an old failure as a pass. Repository knowledge uses standard Markdown, and research data whose licence does not permit redistribution stays outside the repository.
