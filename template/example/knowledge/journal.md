---
title: Journal
project:
  name: teiCrafter example edition
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://dhcraft.org/Promptotyping/
status: active
language: en
created: 2026-12-16
updated: 2026-12-16
authors: [Christopher Pollin]
generated-with: Claude Code (Claude Opus 5.5)
template:
  name: Journal template
  version: 0.7
  url: https://dhcraft.org/Promptotyping/templates/journal.md
related: [project, decisions]
---

# Journal

## Open

- The transcription in `docs/data/wordsworth-song.tei.xml` and the borders in [annotation](annotation.md) are an LLM agent's work and wait for the maintainer to check them against the page image named in [sources](sources.md#origin).
- D1, D3 and D4 in [decisions](decisions.md) wait for the maintainer's confirmation.

## Entries

### 2026-12-16 Example edition of one poem

- Trigger: step 4 of teiCrafter 0.2.0, a small poem edition as the example of the repository.
- Found: the proofread Wikisource transcription of page 52 agrees in every word with the transcription from the page image. The print sets a space before `!` and `;`, which the transcription leaves out.
- Decided: teiCrafter maintainer: "A poem has no measures, so its editor shows none." The edition therefore marks only `lg`, `l` and `persName` (D2).
- Rejected: `head` and `hi` for the heading and the italics, see D3.
- Changed: annotation.md#Entries with three entries, decisions.md with D1 to D4, `docs/data/wordsworth-song.tei.xml` and `docs/data/NOTICE.md`.
- Evidence: validation of `docs/data/wordsworth-song.tei.xml` against `docs/core/schemas/tei-p5-4.11.0/tei_all.rng` with lxml, result valid, on 2026-12-16.
