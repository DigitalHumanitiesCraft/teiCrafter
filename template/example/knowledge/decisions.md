---
title: Decisions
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
related: [project, sources, annotation, journal]
---

# Decisions

The decisions in force for the example edition that go beyond the rule for a single element, with their reasons.

## D1 The 1800 print is the source

- Decision: the poem is transcribed from page 52 of volume 2 of *Lyrical Ballads*, 1800, in the scan of the copy of Duke University Libraries.
- Reason: the scan is openly available and in the public domain, and a proofread transcription of the same page on Wikisource allows a comparison ([sources](sources.md#origin)).
- Decided by: LLM agent on the maintainer's commission to choose a short public-domain poem with a personal name, 2026-12-16. The choice can be revised by the maintainer.

## D2 The edition marks lines, stanzas and personal names

- Decision: the edition uses `lg`, `l` and `persName`, and the editor shows nothing else.
- Reason: teiCrafter maintainer: "A poem has no measures, so its editor shows none." The poem names one person and one place, and the purpose needs only the person.
- Rejected: `placeName` for `Dove` in line 2, because the purpose does not need places.
- Decided by: teiCrafter maintainer, 2026-12-16

## D3 Typography is not encoded

- Decision: the heading `SONG.`, the two rules beneath it, the indentation of the even lines, the italics of `liv’d` and the space before `!` and `;` are not encoded. The title stands in the TEI header.
- Reason: the purpose needs the verse structure and the name, and the page image linked in the header shows the typography.
- Rejected: `head` for the heading and `hi` for the italics, because each would add an element the editor would then show.
- Decided by: LLM agent, 2026-12-16, awaiting the maintainer's confirmation.

## D4 Persons stand in the document's standOff

- Decision: each person named in the poem is a `person` with `xml:id` in a `listPerson` inside the document's [`standOff`](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ref-standOff.html), and `persName/@ref` points to it.
- Reason: one poem with one person needs no register file, and the core can use elements with `xml:id` in the document as the register of a reference attribute.
- Rejected: a register file in `docs/edition/`, because it would hold a single entry. Also rejected was `particDesc` in the header, which the Guidelines allow for [persons named in a text](https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/ref-particDesc.html), because `standOff` keeps such contextual information apart from the description of the file.
- Decided by: LLM agent, 2026-12-16, awaiting the maintainer's confirmation.
