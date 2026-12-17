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
  alias: https://dhcraft.org/Promptotyping/#promptotyping-document-plan
status: active
created: 2026-10-10
updated: 2026-12-17
language: en
related: [project, specification, architecture, testing, derivation, journal, INDEX]
---

# Plan

This plan leads from the present state to version 1.0 of the editor core, whose proofs of completion stand in the [project](project.md#completion-of-version-10). It has four stages, version 0.2.0, the takeover by szd-teiCrafter, the trials and version 1.0. A version below 1.0 is a working state named by what it makes possible, and the changes planned for it are the issues of its milestone.

## State

Milestone 1 corrected every reproduced defect that could change a document without a deliberate edit, each with a test that failed before its correction ([journal](journal.md)). The indentation that Enter adds is a named exception of TC-FID-04.

Of version 0.2.0, steps 1 to 4 are built. The core lies in the [layout](architecture.md#layout-of-the-core) with its version file and hash list, the SZD edition is a test edition under `test/editions/szd/`, the registry describes marks of any element with value kinds from the schema, the interface speaks English and German, and the poem edition, the knowledge skeleton, the guide, the two edition commands, the README and the changelog are in. Of step 5, the independent checks ran on 2026-12-17, the test suites, an exercise of the example and the SZD edition in Chromium and a reviewer with a fresh context who also added a trial slot in a copy, and their findings led to the corrections of commit `a15088f` ([journal](journal.md)). Two agents who did not know the repository then each set up an edition from the guide alone, and two others edited in them ([journal](journal.md)). The check `predecessor` is not built, so that the separation changed no behaviour rests on the unit and browser cases, which were adapted to the new paths. Which requirements the code meets beyond its tests is not established, and the [known deviations](specification.md#known-deviations-of-the-starting-state) list what is known.

Version 0.3.0 followed on 2026-12-17 ([after version 0.2.0](#after-version-020)). On the same day the core gained the abilities the Wenzelsbibel needs to become an edition of it, as ten packages each examined by a reader with a fresh context ([derivation](derivation.md#wenzelsbibel)). They stand under version 0.4.0 in the [changelog](../CHANGELOG.md). Their tests ran per package, and the full `npm run check` passed on main afterwards on the same day.

## Version 0.2.0

Version 0.2.0 is the first finished and tested working state from which a person with a coding agent builds the editor of an edition project. The operator set its goal, its layout and its order of work on 2026-12-16.

1. The old stock leaves the current state, the repository moves into the [layout](architecture.md#layout-of-the-core), and the SZD edition is separated from the core, without a change of behaviour. The frozen application, the paused library and their tests stay in Git history. The SZD edition becomes the larger test edition under `test/editions/szd/`. The check `predecessor` shows that nothing changed. It runs a fixed list of scripted edits in this editor and in the SZD editor at commit `2db102b` and compares the bytes. Its edits annotate a person, an organisation, a place and a date, resolve each kind of marker, remove a mark, accept, withdraw an acceptance by a later edit, record an editor and accept a proposal, each in a file with LF and one with CRLF line endings. A hash list of the core and a version file follow, and one changed byte in a core file turns the hash check red.
2. Actions and marks for any element. The registry names elements and attributes, the core takes value kind, one value or several, allowed values and description from the schema, the mark card edits every mark, and required attributes may form a group (TC-EDT-06 to TC-EDT-08, TC-VAL-06).
3. The texts of the interface in English and German, and the edition names a language (TC-EDN-07).
4. A poem edition as the example in `docs/edition/` and `docs/data/` (TC-EDN-08), the guide for building one's own editor, the README and the changelog. The guide is finished when an uninvolved reader can name every step of setting up an edition from it.
5. An independent review of the whole state, then an uninvolved agent sets up an edition from the guide.

Built beyond the four steps, each on a decision of the operator of 2026-12-16 after using the editor, are any further element of the schema beside the set of the edition (TC-EDT-11), parts that replace a paragraph such as the parts of a letter (TC-EDT-12), an (i) beside every proposed or computed value (TC-NFR-06), an overview of the keyboard shortcuts (TC-NFR-07), new documents from a template, empty or from a plain text file (TC-NFR-03), end tags completed in the XML view (TC-FID-04), page images from the facsimile of the TEI file and cells of a table row (TC-FAC-02, TC-EDT-05), a look of its own for a kind of mark through `data-action`, and the corrections from the operator's rehearsal and trial ([journal](journal.md)).

The operator decided on 2026-12-17 that this state and the SZD editor on its core go to their public addresses together.

## After version 0.2.0

Version 0.3.0 adds the attributes of the elements around a place (TC-EDT-13) and corrects two known deviations. The operator decided on 2026-12-17 that a trial edition gives the core general abilities and nothing of its own. A panel for the header of a document and a mark over several rows are therefore left to the edition that needs them.

After version 0.3.0 nothing is built into the core in advance. Work goes on when an edition needs something, and the language corpus trial and the steps to version 1.0 below wait with it. The Wenzelsbibel is the first edition whose needs were built this way.

The set-up of two editions from the guide on 2026-12-17 raised these needs of the core, without a decision of the operator. They wait until an edition needs them.

- A slot that hides the facsimile pane for an edition without images, and one that names the view in which a document opens.
- The text view honours `@join` and reaches empty elements, such as the two empty `w` of a contraction in ParlaMint, only under the word model (TC-EDT-18), so an edition without word elements has neither.
- The document index counts a page before the first `pb` and takes the title from an element the edition names.
- A command that validates an example of an encoding with the parser the core ships, since the guide now relies on lxml.
- Wording of the working state, such as “Ready for acceptance”, for a project that corrects values and has no acceptance.

### Next steps

1. Version 0.4.0 is published, and the operator sets the tags of 0.3.0 and 0.4.0 with their releases ([rules](../AGENTS.md#versions-issues-and-commits)).
2. The Wenzelsbibel moves onto the core in its own repository and is accepted by the byte comparison that [derivation](derivation.md#wenzelsbibel) describes. What the move shows the core lacks becomes an issue for version 0.5.0, stated without details of the edition.

## Takeover by szd-teiCrafter

szd-teiCrafter replaces its editor with a copy of the core and keeps only its edition folder and its documents, which stay at their paths. The operator accepts the SZD edition there once ([proof 1](project.md#completion-of-version-10)). The SZD edition then leaves `test/editions/szd/` of this repository, and its scripted edits remain the check of each later core version.

szd-teiCrafter has run on a copy of the core since 2026-12-17, and its journal records that the operator accepted its published pages on that day. The check `predecessor`, the entry condition of the takeover, has not run, and the SZD edition still lies under `test/editions/szd/`.

## Trials

Two trial editions test the breadth of the core ([trial editions](derivation.md#trial-editions)). What a trial needs of the core enters it as a general ability, with small fixtures of its own.

- The account book trial took place on 2026-12-16 and 2026-12-17, and what it showed stands in [derivation](derivation.md#account-book).
- The language corpus trial needs proposals that set attributes (TC-PRO-01), reading direction (TC-EDT-09) and `front` and `back` (TC-EDT-10). Words joined by `@join` and empty word elements are built with the word model (TC-EDT-18). An uninvolved agent sets up the ParlaMint session of the Israeli parliament from the guide and makes three edits fixed beforehand.

Each observation of a trial ends as a correction of the guide, a slot, a correction of the core or a recorded rejection, and saving changes only the edits. The record of a trial shows that the file opens, that saving without an edit returns the same bytes, that given annotations yield their expected files, and which changes of the core it needed.

## Version 1.0

Version 1.0 is the finished, fully tested and stable version that the operator defined ([completion](project.md#completion-of-version-10)).

1. The fidelity corpus of public TEI files across genres, sizes, line endings and character sets, with files that must be refused, is chosen and committed before its first run.
2. The remaining requirements of the core are met and the mandatory check runs as one command (`tools/check.mjs`) with a check per requirement.
3. A fresh context with an empty configuration and a clone of the candidate repeats every check, plants faults of its own and writes expected files of its own. The operator examines a hand sample of fixed size, drawn with a seed before the candidate stands. The deviations lead to a second candidate and a complete repetition.
4. The SZD edition runs on the candidate that becomes the release. A new `SECURITY.md` for the core, then the operator publishes with tag and release.

## How a work package proceeds

The operator lets the session carry out the work with subagents. Work on different files runs side by side, work on the same files follows in order, and the session stops only for a decision that lies with the operator.

1. The brief names the requirements and the test that will fail.
2. The test is written and shown to fail on the present state.
3. The correction follows, the test passes, and the tests under `test/` run as a whole.
4. The session runs the tests itself and reads the change. A reader with a fresh context, who receives the change and the requirements without the builder's report, examines every change of where or when the editor writes, because in milestone 1 the builder's tests passed while such a reader found regressions in the callers.
5. Where something visible changes, the session exercises it in the browser at a local address.
6. The session writes the knowledge documents, commits and reports what changed, the evidence and what was not checked.

A finding that contradicts the specification or the architecture is written into that document before the code follows.

## Later work

- The tests become compact in the [direction](testing.md#direction-for-the-refactoring) the operator set, and each fault that a removed test caught turns another test red.
- A Content Security Policy, checked image description fields, limits, duplicates and write permission per file (TC-SEC-01, TC-SEC-03, TC-SEC-04).
- A test edition for the operations with its hostile corpus and expected files (TC-FID-02), and a default edition that reports an unresolved inclusion (TC-EDN-03).
- The size check takes a named file (TC-NFR-04).
- The library modules, the Firefox download path and the register of public statements (TC-NFR-01, TC-NFR-02, TC-EDT-01, TC-SAV-01, TC-SAV-06, TC-TEAM-01).

### Needs reported by the SZD edition

szd-teiCrafter reports its needs of the core here, and a later need arrives as an item in `## Open` of the [journal](journal.md#open).

- Asked for with step 1 of version 0.2.0: register search by whole words or name beginnings instead of substrings, which today still match, and one helper for downloads, which `files.js`, `review.js` and `settings.js` still each write. The parser messages speak the language of the interface, and the cards are placed by one helper.
- With the operator's open requirements on the action menu, the documents dialog and the actions dialog ([design](design.md#requirements-carried-over-from-the-szd-editor)).
- With the test refactoring, the browser check split per run with a local stand-in for the IIIF manifest.
- After version 1.0, unless an edition needs them first, the card of an authority-linked person with name and dates from the authority service, a flag for a register hit that is also a work title, a new measurement of the place ranking, a link to the version history of the open file, a document index that follows state changes without a manual step, a quieter display of the working state with counts per kind of mark and per page, assignment of documents to persons, a way to the next open document, and work on documents beyond the size limit, by checks on changed lines only, decorations for the visible part only, parsing in the worker and editing one section at a time, each measured with the size check. A comparison of 2026-10-30 on the codex of the Wenzelsbibel found that editing a section in an editor state of its own loses the undo history at every change of section, while one state over the whole text loaded in 6.8 s and answered a key in 12 to 19 ms. Such work therefore narrows what is parsed, checked and drawn, and keeps one state.

### After version 1.0

- The derivation trial repeated on editions drawn with a seed from a public list, with the number of runs and the share that must succeed fixed before the first run. A run that needs a change of the core counts as a gap of the core.
- The comparison with the tools an edition team would otherwise use.
- The Hersch edition is set up on the core in a trial copy, every change of a core file is recorded with its reason, and hersch-teiCrafter takes over the core in its own repository, agreed with its team.
- A person from outside repeats the opening of a file of their own by following the README.

## Decisions needed later

Each with its options and the session's recommendation.

- Who examines before version 1.0. A fresh context of the same family of LLM, one of another family, or a person from outside as well. The recommendation is another family where one is available, because builder and examiner of one family can share a misreading, and the person from outside after version 1.0.
- A type check and a lint of the core. Add them with the test refactoring or with the mandatory check. The recommendation is with the test refactoring, which rewrites the checks anyway.
- Which result of a trial would make the operator rescope or drop the core. The recommendation is the failure criterion of proof 2, a second set-up that still needs a change of the core.
- How an edition receives an urgent correction between two versions. The recommendation is a patch version of the core, which the edition replaces as a whole like any version.
- Where the register of changes and the register of public statements are kept. The recommendation is the changelog and a register in the knowledge base.
- Whether the SZD team has been asked about the takeover. The recommendation is to ask before the takeover.
