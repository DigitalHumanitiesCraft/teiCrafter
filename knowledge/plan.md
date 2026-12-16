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
updated: 2026-12-16
language: en
related: [project, specification, architecture, testing, derivation, journal, INDEX]
---

# Plan

This plan leads to version 1.0 of the editor core under [`core/`](../core/README.md), whose proofs of completion stand in the [project](project.md#completion-of-version-10). The open work of the frozen application under `docs/` and of the paused library under `src/` stands in [application plan](frozen/application-plan.md).

## State

Milestone 1 is built. Every package and every autonomous defect of it was examined by an independent read-only reader, and the job `core` of the workflow runs the unit tests, the browser cases and the fidelity comparison with its planted normalisations on every push ([testing](testing.md#what-runs-today)). Only the maintainer's decision on TC-FID-04, the white space that Enter adds, remains open before milestone 1 is formally closed. The remaining defects stand in the [known deviations](specification.md#known-deviations-of-the-starting-state), and the [journal](journal.md) records what the reviews found.

The job of the workflow that evaluates the frozen application fails in browser scenarios of that application, which its [open defects](frozen/application-plan.md#open-defects-in-the-base) name. The core does not cause it.

## Next steps

1. The redesigned interface and the reading version for phones are finished and checked on branch `editor-header` (C2.10).
2. C2.1 separates the SZD edition from the core, and the first version of the guide for building one's own editor is written with it (C2.11).
3. szd-teiCrafter takes over the separated core, and the maintainer accepts the SZD edition there once.
4. The account book trial, first the dry run by an uninvolved agent and then the maintainer's own trial (C2.3).
5. The language corpus trial (C2.13).
6. The publication conditions and the rest of milestone 2 and milestone 3, then version 1.0.

The refactoring of the tests (C2.12) follows C2.1, and C2.4 to C2.9 take their places in the order notes under milestone 2.

## Decisions needed later

Each with its options in the [specification](specification.md#open-decisions-of-the-core):

- XSD and Schematron in the schema set of version 1.0, needed before C2.5.
- Where the runnable tree lies in a repository, needed before C2.1.
- A tag of the present state and the removal of `src/`, `public/` and the documents under [`frozen/`](INDEX.md#frozen-application-and-paused-library), needed before the release.
- Whether an LLM of another family and a person from outside take part in milestone 3.

## How a work package proceeds

Since 2026-12-15 the maintainer lets the session carry out the packages with subagents. Packages that touch different files run side by side, packages that touch the same files follow each other, and the session stops only for a decision that lies with the maintainer.

1. The brief of a package names its requirements and the test that will fail.
2. The test is written and shown to fail on the present state.
3. The correction follows, the test passes, and the tests of `core/test/` run as a whole.
4. The session runs the tests itself and reads the change. A reader with a fresh context, who receives the change and the requirements without the builder's report, examines every package that changes where or when the editor writes. Its findings go back to the builder and are corrected with a test each before the commit.
5. Where the package changes something visible, the session exercises it in the browser at a local address, and the maintainer can repeat the action named under milestone 1.
6. The session writes the knowledge documents, commits and reports what changed, the evidence and what was not checked.

Step 4 exists because the tests of the builder passed in both packages on the write path while the independent reader found regressions in the wiring of the callers, among them an acceptance that stayed in a file whose text had changed.

A finding that contradicts the specification or the architecture is written into that document before the code follows.

## Milestones of version 1.0

Version 1.0 is reached in three milestones. A work package is cut so that one coding session completes it. A correction closes with a regression test that failed before the correction. Where the Wenzelsbibel editor needs the same module, it is written here once and copied there at a named commit ([architecture](architecture.md#library-layer)).

- Milestone 1, safe starting state. Every reproduced defect that can change a document without a deliberate edit is corrected, and the checks of the core run in the workflow of the repository.
- Milestone 2, edition boundary found by derivation. The SZD edition leaves the core and runs on it in szd-teiCrafter, an account book and a language corpus are set up as editions, and every place where a trial had to change a core file becomes a slot of the edition module, a correction of the core, a correction of the guide or a recorded rejection.
- Milestone 3, independent repetition and release. A context that built nothing repeats the checks on a clean clone with criteria fixed beforehand, and the maintainer publishes.

### Milestone 1, safe starting state

| Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- |
| C1.1 Checks in the workflow | A job runs the unit tests of `core/test/`, and the browser test dependency is pinned. The steps that test `src/` and `docs/` are named after them. The browser cases and the fidelity comparison run in the same job | Mandatory check | A run of the workflow on main |
| C1.2 Scanner | `lib/xmlscan.js` with the ranges that are not markup and the sequential attribute reader, and `lib/escape.js`. The role declaration, the attribute setter and the header readers become its callers, and a parser confirms each result in the test | TC-SEC-02 | Tests with a comment that contains the end of `titleStmt`, an attribute value that contains `$` and an attribute name inside another value. Each failed before the correction |
| C1.3 Save path | Saving an unchanged text writes nothing. The step before saving runs inside the error handling, a global handler shows errors, the check before the write runs, and the bytes are read back | TC-SAV-02 to TC-SAV-05, TC-SAV-07, TC-FID-03 | Tests with an unedited file and an initials code set, and with a lone surrogate. Each failed before the correction |
| C1.4 No automatic completion, strict opening | The completing extensions leave the editor, invisible characters are shown, a dropped file takes the opening path, and a UTF-16 file without a byte order mark is refused. The browser check runs against local stand-ins for the image and authority services and joins the workflow | TC-FID-03, TC-FID-04, TC-FID-05 | Typing a start tag writes exactly its characters, a drop leaves the open text unchanged, and a UTF-16 file of ASCII characters without a byte order mark does not open |
| C1.5 Line endings inside an edit | Wrapping and unwrapping write their tags as point changes | TC-FID-06 | A test with deviating line endings inside the selection |
| C1.6 Time limits | Validation, the well-formedness check and the patterns of the registry run in a worker with a time limit, and a well-formedness check that could not run says so | TC-VAL-01, TC-VAL-04 | A test with a pattern that backtracks catastrophically, and a test in which a well-formedness check that did not answer is reported as not checked |
| C1.8 Text view on the scanner | The text view takes its bounds and the offsets of its marks from `lib/xmlscan.js`, and text pasted into it is examined for characters that XML forbids | TC-SEC-02 | A test with a `<body>` inside the document type declaration, and one with a pasted control character. Each failed before the correction |
| C1.7 Fidelity over a first corpus | The independent comparison in Python with lxml, bound to the core through the four functions of the [architecture](architecture.md#checks), over public TEI files whose licence is checked per file | TC-FID-01 | The run, and its failure on a planted normalisation |

The maintainer can trigger each reproduced defect once by hand before and after its correction: drop a file on an open document, save an unedited file with an initials code set, insert a comment that contains the end of `titleStmt` and declare a role, and type a start tag. Each is one action in the browser.

### Milestone 2, edition boundary found by derivation

| Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- |
| C2.10 Interface and reading version | The redesigned header, tooltips, icons and document list, and a reading version on small touch screens, on branch `editor-header` ([operator feedback](design.md#operator-feedback)) | TC-NFR-05 | The full browser run passes, and the maintainer has seen the interface on a desktop and on a phone |
| C2.1 Edition out of the core | The import is flattened to `core/js`, and `source.js` with the SZD data moves to `edition/` behind `boot.js`, without a change of behaviour. `VERSION.json` and the hash list are written | TC-EDN-01, TC-EDN-06, TC-SEC-05 | The check `predecessor` returns the same bytes as the SZD editor at commit `2db102b` for the same scripted edits, and one changed byte in a core file turns the hash check red |
| C2.11 Guide | The first version of the guide for building one's own editor, written with C2.1 and corrected after each trial | Proof 3 | An uninvolved agent sets up the dry-run account book from the guide alone |
| Takeover by szd-teiCrafter | szd-teiCrafter replaces its editor with the separated core and its edition folder, and the maintainer accepts the SZD edition there once | Proof 1 | The acceptance of the maintainer |
| C2.12 Test refactoring | The tests become compact in the [direction](testing.md#direction-for-the-refactoring) the maintainer set, after C2.1 has settled the modules they test. A test is removed only when another one fails for the same fault | Mandatory check | Every fault that a removed test caught turns another test red |
| C2.3 Account book | A dry run by an uninvolved agent on a smaller public account book, then the maintainer's own trial with the Laban Morey Wheaton Day Book from the guide ([trial editions](derivation.md#account-book)) | Proofs 2 and 3 | The record of observations, each ended as a correction of the guide, a slot, a correction of the core or a recorded rejection, and saving that changes only the edits. For the dry run, the record fixed on 2026-12-14: the file opens, saving without an edit returns the same bytes, three given annotations yield their expected files, a page turn shows the right image and the core is unchanged, with the lines of own code, the places that needed a change of the core and the tool calls beside it. Whether the dry run keeps the second arm, which copies and rebuilds the SZD editor as the Hersch editor came about, is [open](journal.md#open) |
| C2.13 Language corpus | A public, freely licensed TEI language corpus set up as an edition ([trial editions](derivation.md#language-corpus)) | Proof 2 | The record of observations as in C2.3. The corpus has no page images, so the facsimile check does not apply |
| C2.4 Slots from the register | Each recorded place becomes a slot of the edition module or a correction of the core, among them English interface texts with overrides, the authority service, the kinds of dialog and the facsimile source | TC-EDN-02, TC-EDN-05, TC-EDN-07, TC-FAC-01, TC-REG-01, TC-EDT-02 | The trial editions are set up again without a change of a core file |
| C2.5 Schema set and acceptance | Every entry runs, fallback entries, the checks an acceptance requires. With the maintainer's decision, XSD and Schematron from the schema runtime of the frozen application | TC-VAL-02, TC-VAL-03 | A set with two entries reports two results |
| C2.6 Network and files beside the document | The Content Security Policy from the declared hosts, known fields of an image description, the document list under the check of the address parameter, proposals bound to their document, limits and duplicate identifiers, write permission per file | TC-SEC-01, TC-SEC-03, TC-SEC-04, TC-PRO-01 | A request of the test edition to an undeclared host fails the check |
| C2.7 Test edition and default edition | A small neutral edition for the checks with freely licensed data and marked provenance, and the default edition without a folder | TC-EDN-03, TC-FID-02, uses 1 and 2 of the [project](project.md#users-and-uses) | The operations of the test edition yield their expected files |
| C2.9 Public page | The page of the core with the default edition and the list of editions, which links to the published site of each and starts with Stefan Zweig Digital. It is drafted on branch `core-start-page` and goes online only with version 1.0 | [Public page](project.md#public-page) | A new entry needs a change of the list only, and every link opens the named edition |
| C2.8 Candidate | `core/tools/check.mjs` as the one command with a run summary in which a skipped check is a failure, the listing of requirements without a check, a check for each requirement that no other package names, with a correction and its regression test where that check finds a deviation, the remaining modules of the library layer, the size measurement on a named machine, the Firefox download path, and the register in which every public statement points to its evidence | TC-NFR-01, TC-NFR-02, TC-NFR-04, TC-NFR-05, TC-EDT-01, TC-EDT-03, TC-SAV-01, TC-SAV-06, TC-TEAM-01 | The mandatory check passes without a skip |
| C2.2 Derivation of the Hersch edition | After version 1.0 and after the account book. The Hersch edition is set up on the core in a trial copy, and every change of a core file is recorded with its reason. The tool of the edition team stays untouched | [After version 1.0](project.md#after-version-10) | The register of changes |

C2.10 and C2.1 come first, and C2.11 is written with C2.1. The takeover by szd-teiCrafter follows C2.1, and C2.12 follows it as well. C2.3 precedes C2.13, and C2.4 collects what both trials record. C2.5 and C2.6 do not depend on the trials. C2.9 precedes the candidate in C2.8.

### Milestone 3, independent repetition and release

1. A fresh context with an empty configuration and a clone of the candidate repeats every check, plants faults of its own and writes expected files of its own. Where an LLM of another family is available, it takes this step, because a builder and an examiner of the same family can share a misreading of the specification.
2. The maintainer examines a hand sample of fixed size, drawn with a seed before the candidate stands.
3. The list of deviations leads to a second candidate and a complete repetition.
4. The publication conditions are met.
5. A new `SECURITY.md` for the core. The maintainer then publishes the [public page](project.md#public-page) at the public address, with tag and release, and szd-teiCrafter receives the released version.

### Publication

Version 1.0 is published only when a newcomer can start from it. Three conditions hold before publication.

- A README from which a newcomer opens a file of their own.
- A guide for building one's own editor (C2.11).
- An instruction for visiting coding agents, which says where edition specifics belong and which files of the core are not changed.

### After version 1.0

- The derivation trial repeated on editions drawn with a seed from a public list, with the number of runs and the share that must succeed fixed before the first run. A run that needs a change of the core counts as a gap of the core.
- The comparison with the tools an edition team would otherwise use.
- The Hersch edition (C2.2), and hersch-teiCrafter takes over the core in its own repository, agreed with its team.
- A person from outside repeats the opening of a file of their own by following the README.
