---
title: Plan
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Plan
  version: 0.3
  url: https://dhcraft.org/Promptotyping/promptotyping-document/plan
status: active
created: 2026-10-10
updated: 2026-12-17
language: en
topics: ["[[Planning]]", "[[TEI XML]]", "[[Promptotyping]]"]
related: [project, specification, architecture, testing, derivation, journal, INDEX]
---

# Plan

This plan leads from the present state to version 1.0 of the editor core, whose proofs of completion stand in the [project](project.md#completion-of-version-10). A version below 1.0 is a working state named by what it makes possible, and the changes planned for it are the issues of its milestone ([rules](../AGENTS.md#versions-issues-and-commits)).

## State

Versions 0.2.0, 0.3.0 and 0.4.0 are built on main, and their delivered abilities and review status are recorded in [CHANGELOG.md](../CHANGELOG.md). `npm run check` passed on main after the version 0.4.0 packages landed on 2026-12-17.

Since version 0.3.0 nothing is built into the core in advance. Work proceeds when an edition needs an ability, and the language corpus trial and the remaining steps to version 1.0 follow that rule. The check `predecessor` is not yet built, and which requirements the code meets beyond its tests is not established as a whole ([known deviations](specification.md#known-deviations)).

## Next

1. Publish version 0.4.0, with the operator setting the tags and releases for 0.3.0 and 0.4.0 ([rules](../AGENTS.md#versions-issues-and-commits)).
2. Complete version 0.5.0-dev follow-ups surfaced by migrating a multi-megabyte word-level manuscript edition onto the unchanged core:
   - Large-document performance (TC-NFR-04): avoid full-document main-thread reads and full-text worker reposts after every typing pause or caret move on 2 to 5 MB documents.
   - Well-formedness parser flags: evaluate enabling `XML_PARSE_SKIP_IDS` and `XML_PARSE_HUGE` in `wellformed.js` so duplicate `xml:id` values defer to schema validation and deep nesting stays checkable.
   - Configurable root and page-break elements for initial caret placement and facsimile following instead of hardcoded `<pb` / `<body` lookups.
   - Text-view accessibility and word-model refinements (minimum line target height and contrast, hiding raw tag names in user refusal messages, indented `<choice>`/`<supplied>` whitespace inside `<w>`, and nested word-element edge cases).

## Remaining for 1.0

### Takeover by szd-teiCrafter

szd-teiCrafter has run on a copy of the core since 2026-12-17, and its journal records that the operator accepted its published pages on that day. The check `predecessor`, the entry condition of the takeover, has not run, and the SZD edition still lies under `test/editions/szd/`.

The check `predecessor` runs a fixed list of scripted edits in this editor and in the SZD editor at commit `2db102b` and compares the bytes. Its edits annotate a person, an organisation, a place and a date, resolve each kind of marker, remove a mark, accept, withdraw an acceptance by a later edit, record an editor and accept a proposal, each in a file with LF and one with CRLF line endings. Once `predecessor` passes and the takeover is complete ([proof 1](project.md#completion-of-version-10)), the SZD edition leaves `test/editions/szd/`, and its scripted edits remain the check of each later core version.

### Trials

Two trial editions test the breadth of the core ([trial editions](derivation.md#trial-editions)). What a trial needs of the core enters it as a general ability, with small fixtures of its own.

- The account book trial took place on 2026-12-16 and 2026-12-17, and what it showed stands in [derivation](derivation.md#account-book).
- The language corpus trial needs proposals that set attributes (TC-PRO-01), reading direction (TC-EDT-09) and `front` and `back` (TC-EDT-10). Words joined by `@join` and empty word elements are already built with the word model (TC-EDT-18). An uninvolved agent sets up the ParlaMint session of the Israeli parliament from the guide and makes three edits fixed beforehand.

Each observation of a trial ends as a correction of the guide, a slot, a correction of the core or a recorded rejection, and saving changes only the edits. The record of a trial shows that the file opens, that saving without an edit returns the same bytes, that given annotations yield their expected files, and which changes of the core it needed.

### Release candidate and version 1.0

Version 1.0 is the finished, fully tested and stable version that the operator defined ([completion](project.md#completion-of-version-10)).

1. Choose and commit the fidelity corpus of public TEI files across genres, sizes, line endings and character sets, with files that must be refused, before its first run.
2. Meet the remaining requirements of the core and run the mandatory check as one command (`tools/check.mjs`) with a check per requirement.
3. Have a fresh context with an empty configuration and a clone of the candidate repeat every check, plant faults of its own and write expected files of its own. The operator examines a hand sample of fixed size, drawn with a seed before the candidate stands. Deviations lead to a second candidate and a complete repetition.
4. Run the SZD edition on the candidate that becomes the release, write a new `SECURITY.md` for the core, and have the operator publish with tag and release.

### Core hardening and test refactoring

- Compact the tests in the [direction](testing.md#direction-for-the-refactoring) the operator set, ensuring every fault a removed test caught turns another test red.
- Add a Content Security Policy, checked image description fields, size limits, duplicate rejection and write permission per file (TC-SEC-01, TC-SEC-03, TC-SEC-04).
- Build a test edition for the operations with its hostile corpus and expected files (TC-FID-02), and make the default edition report an unresolved inclusion (TC-EDN-03).
- Let the size check take a named file (TC-NFR-04).
- Complete the library modules, the Firefox download path and the register of public statements (TC-NFR-01, TC-NFR-02, TC-EDT-01, TC-SAV-01, TC-SAV-06, TC-TEAM-01).

### Needs reported by the SZD edition

szd-teiCrafter reports its needs of the core here, and a later need arrives as an item in `## Open` of the [journal](journal.md#open).

- Register search by whole words or name beginnings instead of substrings, one shared helper for downloads (currently written separately in `files.js`, `review.js` and `settings.js`), parser messages in the language of the interface, and one shared helper for card placement.
- The operator's open requirements on the action menu, the documents dialog and the actions dialog ([design](design.md#open-design-items)).
- With the test refactoring, split the browser check per run with a local stand-in for the IIIF manifest.

### Deferred core needs from guide trials

The set-up of two editions from the guide on 2026-12-17 raised these needs of the core without an operator decision. They wait until an edition needs them.

- A slot that hides the facsimile pane for an edition without images, and one that names the view in which a document opens.
- Honouring `@join` and reaching empty elements in the text view outside the word model (TC-EDT-18).
- Counting a page before the first `pb` in the document index and taking the title from an element the edition names.
- A command that validates an encoding example with the parser the core ships, since the guide currently relies on lxml.
- Wording of the working state, such as “Ready for acceptance”, for a project that corrects values and has no acceptance.

## Decisions needed later

Each item states its options and the session's recommendation.

- Who examines before version 1.0. Options are a fresh context of the same family of LLM, one of another family, or a person from outside as well. The recommendation is another family where one is available, because builder and examiner of one family can share a misreading, and a person from outside after version 1.0.
- When to add a type check and a lint of the core. Options are with the test refactoring or with the mandatory check. The recommendation is with the test refactoring, which rewrites the checks anyway.
- Which result of a trial would make the operator rescope or drop the core. The recommendation is the failure criterion of proof 2, a second set-up that still needs a change of the core.
- How an edition receives an urgent correction between two versions. The recommendation is a patch version of the core, which the edition replaces as a whole like any version.
- Where the register of changes and the register of public statements are kept. The recommendation is the changelog and a register in the knowledge base.
- Whether the SZD team has been asked about the takeover. The recommendation is to ask before the takeover completes.
- Whether the core also writes a register kept in TEI, beside the JSON register file of TC-REG-04. Options are keeping JSON-only writable registers until a second edition needs writable TEI registers, or adding TEI register writing to the core. The recommendation is to stay with JSON register files until an edition requires writable TEI registers, because TEI register schemas vary across projects.

## After version 1.0

- Repeat the derivation trial on editions drawn with a seed from a public list, with the number of runs and the share that must succeed fixed before the first run. A run that needs a change of the core counts as a gap of the core.
- Compare the core with the tools an edition team would otherwise use, such as LEAF-Writer, naming what the editor can and cannot do.
- Set up the Hersch edition on the core in a trial copy, record every change of a core file with its reason, and have hersch-teiCrafter take over the core in its own repository by agreement with its team.
- Have a person from outside repeat opening a file of their own by following the README.
- Post-1.0 needs reported by the SZD edition, unless an edition needs them sooner, namely the card of an authority-linked person with name and dates from the authority service, a flag for a register hit that is also a work title, a new measurement of the place ranking, a link to the version history of the open file, a document index that follows state changes without a manual step, a quieter display of the working state with counts per kind of mark and per page, assignment of documents to persons, a way to the next open document, and work on documents beyond the size limit. A comparison of 2026-10-30 on the codex of the Wenzelsbibel found that editing a section in an editor state of its own loses the undo history at every change of section, while one state over the whole text loaded in 6.8 s and answered a key in 12 to 19 ms. Scaling therefore narrows what is parsed, checked and drawn, and keeps one state.
