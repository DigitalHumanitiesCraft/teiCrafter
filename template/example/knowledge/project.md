---
title: Project
project:
  name: teiCrafter example edition
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
status: draft
language: en
created: 2026-12-16
updated: 2026-12-16
authors: [Christopher Pollin]
generated-with: Claude Code (Claude Opus 5.5)
method:
  name: Promptotyping
  url: https://dhcraft.org/Promptotyping/
template:
  name: Project template
  version: 0.3
  url: https://dhcraft.org/Promptotyping/templates/project.md
knowledge-sources:
  institutions:
    Duke University Libraries: https://library.duke.edu/
  standards:
    TEI P5 Guidelines: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/
related: [sources, annotation, decisions]
---

# Project

The example edition of teiCrafter marks the verse structure and the one personal name of the poem "Song" by William Wordsworth, printed in 1800, so that people setting up an edition of their own can see a complete small edition from its sources to its editor.

## People and roles

- teiCrafter maintainer: Digital Humanities Craft OG, commissions the example, decides the choice of elements and accepts the rules.
- LLM agent: Claude Code, transcribes the poem from the page image, encodes it, proposes the entries of [annotation](annotation.md) and sets up `docs/edition/`. Its work counts as a proposal until the maintainer has checked it.

## Purpose

The edition shows on material that fits on one page what an edition of teiCrafter consists of, namely knowledge documents, a registry in `docs/edition/` and a TEI document. It is used by editors who set up an edition with an agent and by developers who test the core on an edition that needs only three elements.

## Requirements

- R1 The editor opens `docs/data/wordsworth-song.tei.xml` and saves it without changing any byte outside an edit.
- R2 A person marks a name in a verse line as `persName` and links it to a `person` in the document's `standOff`.
- R3 The editor offers actions only for `lg`, `l` and `persName` and shows no field, action or label for any other element.

## Delimitations

- Places are not marked, because the one place the poem names, `Dove` in line 2, is not needed for the purpose.
- Typography is not encoded, because the page image shows it and the purpose does not need it ([D3](decisions.md#d3-typography-is-not-encoded)).
- Other printings of the poem are not collated, because the edition demonstrates the editor and makes no claim about the history of the text.

## Licence

The poem is in the public domain. The transcription and the TEI encoding stand under CC BY 4.0, and the code of teiCrafter under the MIT licence in `LICENSE`. The rights of the source are set out in [sources](sources.md#rights) and in `docs/data/NOTICE.md`.
