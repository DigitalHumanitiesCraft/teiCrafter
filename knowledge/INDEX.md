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
updated: 2026-12-22
language: en
version: "0.23"
topics: ["[[TEI XML]]", "[[Knowledge Base]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, derivation, plan, variant-common-core, journal]
---

# teiCrafter Knowledge Base

This folder describes the editor core under `docs/core/`: how it works, why it is built as it is, how it is adapted, changed and tested, and where its limits lie. It is written for developers and for coding agents. The knowledge a project keeps about its own texts is of another kind, and its skeleton lies under [`template/knowledge/`](../template/knowledge/INDEX.md), with a filled example for the example poem under `template/example/knowledge/`. A project that only builds its editor starts with the [guide](../guide.md).

## Documents of the core

| Document | Owning question |
| --- | --- |
| [Project](project.md) | What is the core for, how broad is it, when is version 1.0 finished, who uses it, and which decisions are fixed? |
| [Specification](specification.md) | What do editors need the core for, which of these needs are unmet, which requirements does the core meet, which check shows it, what is not part of version 1.0, and where does the present code deviate? |
| [Architecture](architecture.md) | With which concepts does the core work, which technologies does it use and why, how is it laid out, where do edition contract, save path, workers and trust boundaries run, and how is the core changed? |
| [Data](data.md) | Which files does the core read and write, from the canonical XML string to the document index? |
| [Design](design.md) | How does the interface look and behave, and what did the operator ask of it? |
| [Testing](testing.md) | Which checks run, how is a test added, and what is not checked? |
| [Derivation](derivation.md) | How is an edition set up and given a newer core, how do its findings return, which trial editions test the breadth, and which derivations were observed? |
| [Plan](plan.md) | Where does the work stand, and what leads to version 1.0? |
| [Decision: one editor core](variant-common-core.md) | Why did the product change to the core, against which alternatives, and what was given up? |
| [Journal](journal.md) | What is open, and which decisions and reasons led to the present state? |

## Reading routes

- How the core works stands in the [conceptual model](architecture.md#conceptual-model), the [layout](architecture.md#layout-of-the-core) and the [edition contract](architecture.md#edition-contract).
- The technologies and the reasons for them stand in the [architecture](architecture.md#technologies-and-why).
- An edition adapts the core by the [guide](../guide.md), the [edition contract](architecture.md#edition-contract) and the files described in [data](data.md#edition-folder).
- The core is changed and extended by the rules of [changing the core](architecture.md#changing-the-core) and the [work package procedure](../AGENTS.md#work-package-procedure).
- The checks and how a test is added stand in [testing](testing.md).
- What changed for an edition from one version to the next stands in the [changelog](../CHANGELOG.md), with the changes of the edition contract apart.
- An edition takes over a newer core as [derivation](derivation.md#taking-over-a-newer-core) describes.
- The limits of the core are what is [not part of version 1.0](specification.md#not-part-of-version-10), the [known deviations](specification.md#known-deviations) and what is [not checked](testing.md#not-checked-today).
- Work of several persons on one document, and why it is not connected yet, stands in [working together](architecture.md#working-together) and in `## Open` of the [journal](journal.md#open).
- A session re-enters through [AGENTS.md](../AGENTS.md), this index, `## Open` and the newest entry of the [journal](journal.md), and the [state](plan.md#state). Git shows the actual branch, revision and uncommitted changes.

## Frozen application and paused library

The application published under `docs/` until version 0.2.0 and the library that was to follow it under `src/` left the current state with that version. Their code is last whole at commit `0c0922a`. Their documents, the full journal before 2026-12-15 and the reports on them were removed on 2026-12-17, after what still holds had entered the documents above, and are read at commit [`7333294`](https://github.com/DigitalHumanitiesCraft/teiCrafter/tree/73332944b5f3c9667bf0bb8184d2cc16572ac273/knowledge/frozen). The contract of the SZD converter stands in [szd-htr](https://github.com/chpollin/szd-htr-ocr-pipeline/blob/main/knowledge/converter-reference.md).

## Documentation maintenance

This index owns the shared documentation schema version in its top-level `version` field, and the other documents omit it. It changes only when the shared document contract changes, such as required metadata or document functions. Frontmatter status describes the maturity of a document: `complete` for consolidated reference documents, `draft` for documents still being built, and `active` for those kept current as the work proceeds. No value claims release acceptance or scholarly ratification. The `updated` date records the latest substantive change, and Git holds every revision.

Each statement has one owning document. Requirements belong in the [specification](specification.md), their work in the [plan](plan.md), current facts in their owning document and history in the journal. The terms of the [conceptual model](architecture.md#conceptual-model) are defined there and used in that sense throughout. The person who decides on direction, acceptance and publication is called the operator. A slot is a place where an edition sets something, the check `predecessor` compares the bytes of fixed scripted edits with those of the SZD editor at commit `2db102b` ([specification](specification.md#mandatory-check)), and a trial edition is an edition set up to test the breadth of the core ([derivation](derivation.md#trial-editions)).

Reports under `reports/` keep dated observations. A report names the command, the runtime, the fixtures, the result of each check including skipped ones, and its limits, and a follow-up is linked instead of rewriting an old failure as a pass. The [inventory of 2026-12-16](../reports/core-model-inventory-2026-12-16.md) holds the evidence for the conceptual model. Repository knowledge uses standard Markdown, and research data whose licence does not permit redistribution stays outside the repository.
