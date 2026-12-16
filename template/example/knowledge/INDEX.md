---
title: Index
project:
  name: teiCrafter example edition
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
status: draft
language: en
version: "1"
created: 2026-12-16
updated: 2026-12-16
authors: [Christopher Pollin]
generated-with: Claude Code (Claude Opus 5.5)
method:
  name: Promptotyping
  url: https://dhcraft.org/Promptotyping/
template:
  name: Index template
  version: 0.6
  url: https://dhcraft.org/Promptotyping/templates/index.md
related: [project, sources, annotation, decisions, journal]
---

# Index

These documents record the example edition of teiCrafter, the poem "Song" by William Wordsworth as printed in 1800, and the rules by which it is marked. They are the filled form of the skeleton in `template/knowledge/` and serve people who set up an edition of their own as a model. The edition itself lies in `docs/edition/` and `docs/data/wordsworth-song.tei.xml`.

## Documents

| Path | Function | Routing question | Updated |
|---|---|---|---|
| [project](project.md) | Charter | Who works on which edition, for what purpose, and what must the editor do? | when the commission, the people or a requirement change |
| [sources](sources.md) | Material | Which texts are edited, in what state, with which peculiarities and rights? | when a source is added or its state changes |
| [annotation](annotation.md) | Domain knowledge | Which TEI elements and attributes are marked, what do they mean here, and where are the borders? | when an element, attribute or rule changes, in the same commit as `docs/edition/` |
| [decisions](decisions.md) | Decisions | What was decided, why, and by whom? | when a decision is taken or revised |
| [journal](journal.md) | Provenance | What is open, and how did the edition reach its state? | at every handoff |

## Reading paths

- Starting a session: this index, then `## Open` in [journal](journal.md), then [project](project.md), then the document the task needs.
- Setting up or changing the editor: [annotation](annotation.md), then [decisions](decisions.md), then `docs/edition/`. The annotation document is the source of the registry in `docs/edition/`, and the check reports every element or attribute that stands in only one of the two.
- Judging a mark in the poem: the entry for its element in [annotation](annotation.md), then the page image named in [sources](sources.md).

## Convention

The documents follow the [convention for Promptotyping Documents](https://dhcraft.org/Promptotyping/templates/convention.md), which governs names, frontmatter and structure. The schema version of this knowledge base stands in the frontmatter of this index. The entry format of [annotation](annotation.md) is a contract of its own, described at the top of that document, because a check reads it.

## Terms

### Key

The name of a kind of mark, written as the element name and, where the kind is defined by fixed attribute values, those values in brackets, such as `persName` or `lg[@type="stanza"]`. The same key names the entry in [annotation](annotation.md) and the action in the registry of `docs/edition/`.

### Mark

An element around a passage of the text body that records an editorial decision about it, such as a verse line or a personal name.

### Register

The list a reference attribute points into, either a register file of the edition or elements with `xml:id` in the document itself. In this edition it is the `listPerson` in the `standOff` of the poem.
