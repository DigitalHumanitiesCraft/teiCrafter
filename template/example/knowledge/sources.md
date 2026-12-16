---
title: Sources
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
  name: Data template
  version: 0.3
  url: https://dhcraft.org/Promptotyping/templates/data.md
knowledge-sources:
  institutions:
    Duke University Libraries: https://library.duke.edu/
    Internet Archive: https://archive.org/details/lyricalballadswi03word
related: [project, annotation]
---

# Sources

The edition works on one poem, "Song" by William Wordsworth, transcribed from a scan of the second volume of *Lyrical Ballads* printed in 1800.

## Subject

A poem of three stanzas of four lines each. It speaks of a woman who lived unknown, names her Lucy in line 10 and ends with her death.

## Origin

- Lyrical Ballads, with Other Poems. In Two Volumes, volume 2, London, printed for T. N. Longman and O. Rees by Biggs and Co., Bristol, 1800, page 52. The copy of Duke University Libraries is digitised at the [Internet Archive](https://archive.org/details/lyricalballadswi03word) and held on Wikimedia Commons, where the poem is [page 60 of the file](https://commons.wikimedia.org/w/index.php?title=File:Lyrical_ballads,_Volume_2,_Wordsworth,_1800.djvu&page=60). The transcription in `docs/data/wordsworth-song.tei.xml` was made from that page image by an LLM agent.
- The proofread transcription of the same page on Wikisource, [revision 15737457](https://en.wikisource.org/w/index.php?title=Page:Lyrical_ballads,_Volume_2,_Wordsworth,_1800.djvu/60&oldid=15737457), served as comparison and agrees with the edition's transcription in every word.

## State

Transcription, encoding and the mark of `Lucy` were produced by an unrevised LLM agent on 2026-12-16. The file is valid against TEI All of the core (`docs/core/schemas/tei-p5-4.11.0/tei_all.rng`). No person has yet verified it against the page image.

## Peculiarities

- Apostrophes of elision: `th’` (line 1), `liv’d` (line 9), `ceas’d` (line 10), kept as printed ([Normalisation](annotation.md#normalisation)).
- Space before `!` and `;`: lines 6, 8, 10 and 11, not reproduced ([Normalisation](annotation.md#normalisation)).
- Capitalised common nouns: `Maid` (line 3), `Violet` (line 5), `Eye` (line 6), `Grave` (line 11), kept and not marked ([persName](annotation.md#persname)).
- A line opening with a dash: `— Fair, as a star when only one` (line 7), kept inside the line ([l](annotation.md#l)).
- Italics: `liv’d` (line 9), not encoded ([D3](decisions.md#d3-typography-is-not-encoded)).
- Indentation of the even lines and the heading `SONG.` with two rules, not encoded ([D3](decisions.md#d3-typography-is-not-encoded)).

## Limits

The edition rests on one copy of one printing. Wikisource also holds the poem in Wordsworth's *Poems* of 1815, which was not compared, so the edition says nothing about differences between printings.

## Rights

The poem is in the public domain. Wordsworth died in 1850, according to the catalogue entry of the [Internet Archive](https://archive.org/details/lyricalballadswi03word), so the term of life plus seventy years in Germany and Austria has expired, and Wikimedia Commons marks the scan as [public domain in the United States](https://commons.wikimedia.org/wiki/Template:PD-US). The scan is linked and not copied. The transcription was made from the page image, and Wikisource, whose own contributions stand under CC BY-SA 4.0 according to its [copyright policy](https://en.wikisource.org/wiki/Wikisource:Copyright_policy), served only for comparison. The transcription and the TEI encoding are published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), see `docs/data/NOTICE.md`.
