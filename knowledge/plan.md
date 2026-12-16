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
related: [project, architecture, specification, testing, wenzelsbibel, derivation, views, journal, INDEX]
---

# Plan

The product is the editor core under [`core/`](../core/README.md), specified in the [specification](specification.md) and described in the [architecture](architecture.md). This plan leads to version 1.0 of the core, whose goal and completion criteria stand in the [variant](variant-common-core.md#goal-and-completion). The open work of the frozen application under `docs/` and of the paused library under `src/` stands in a [document of its own](plan-frozen-application.md) and is not part of this plan.

## State and next step

The code under `core/docs/`, with its tests under `core/test/`, comes from the import of the SZD editor at commit `2db102b`. C1.1 is done: one job of the workflow runs the unit tests, the browser cases and the fidelity comparison on every push. The browser cases answer the image and authority services of the SZD edition inside the test and need no network. C1.2 is done for the readers that the [architecture](architecture.md#library-layer) lists: each reads the text through `lib/xmlscan.js`. The text view takes the part it shows, the offsets of its marks and its references from the same scanner (C1.8). The remaining defects stand in the [specification](specification.md#known-deviations-of-the-starting-state), and the [journal](journal.md) records what the independent reviews found.

C1.3, C1.4, C1.5 and C1.6 are done. A save plans its edits on the text, checks them, writes, reads the bytes back and only then lets the edits enter the editor, every step ends within a time limit, and wrapping writes its tags as point changes. The browser cases under `core/test/browser/` run in the job of the workflow beside the unit tests. C1.7 is done for a first corpus: `core/tools/fidelity/fidelity.py` compares the bytes of an unedited save with the file over the TEI files under `core/docs/data` and the variants derived from them, and fails on each planted normalisation. The workflow runs it and then once with each planted normalisation, where it has to fail. While a person types the editor adds no bracket and no tag of its own, every file reaches it through one strict opening path, and well-formedness, validation and the patterns of the registry run in workers with a time limit. C1.8 is done: the text view writes only into character data of the part it shows, refuses characters that XML forbids, refuses a change that would remove source the view does not draw, keeps carets and edits on drawn empty lines, handles CRLF offsets accurately, and refuses typing over selections between blocks or pages. The stored status is read by one rule across the check worker, the browser DOM check, and the scanner (the `revisionDesc` child of the first TEI `teiHeader`, prefixed or default namespace), and acceptance and work records escape and validate their inserted values. With it every package and every autonomous defect of milestone 1 is built and examined by an independent read-only reader. Only the operator's decision on `TC-FID-04` (the white space that Enter adds) remains open before formal milestone 1 closure. The Wenzelsbibel editor copies the scanner at the commit that added it, `cf5a6fc`.

The job of the workflow that evaluates the frozen application fails in browser scenarios of that application, which the [open defects in the base](plan-frozen-application.md#open-defects-in-the-base) name. The core does not cause it.

No open decision blocks milestone 1. These decisions of the operator are needed later, each with its options in the [specification](specification.md#open-decisions-of-the-core) or the [variant](variant-common-core.md#open):

- XSD and Schematron in the schema set of version 1.0, needed before C2.5.
- Where the runnable tree lies in a repository, needed before C2.1.
- A tag of the present state and the removal of `src/`, `public/` and the documents of the two earlier states, needed before the release.
- Whether an LLM of another family and a person from outside take part in milestone 3.

## How a work package proceeds

Since 2026-12-15 the operator lets the session carry out milestone 1 with subagents. Packages that touch different files run side by side, packages that touch the same files follow each other, and the session stops only for a decision that lies with the operator.

1. The brief of a package names its requirements and the test that will fail.
2. The test is written and shown to fail on the present state.
3. The correction follows, the test passes, and the tests of `core/test/` run as a whole.
4. The session runs the tests itself and reads the change. A reader with a fresh context, who receives the change and the requirements without the builder's report, examines every package that changes where or when the editor writes. Its findings go back to the builder and are corrected with a test each before the commit.
5. Where the package changes something visible, the session exercises it in the browser at a local address, and the operator can repeat the action named under milestone 1.
6. The session writes the knowledge documents, commits and reports what changed, the evidence and what was not checked.

Step 4 exists because the tests of the builder passed in both packages on the write path while the independent reader found regressions in the wiring of the callers, among them an acceptance that stayed in a file whose text had changed.

A finding that contradicts the specification or the architecture is written into that document before the code follows.

## Milestones of version 1.0

Version 1.0 is reached in three milestones. A work package is cut so that one coding session completes it. A correction closes with a regression test that failed before the correction. Where the Wenzelsbibel editor needs the same module, it is written here once and copied there at a named commit ([architecture](architecture.md#library-layer)).

- **Milestone 1, safe starting state.** Every reproduced defect that can change a document without a deliberate edit is corrected, and the checks of the core run in the workflow of the repository.
- **Milestone 2, edition boundary found by derivation.** The SZD edition leaves the core, the Hersch edition and two editions from outside are derived in trial copies, and every place where a derivation had to change a core file becomes a slot of the edition module or a correction of the core.
- **Milestone 3, independent repetition and release.** A context that built nothing repeats the checks on a clean clone with criteria fixed beforehand, the derivation trial is repeated, and the operator publishes.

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

The operator can trigger each reproduced defect once by hand before and after its correction: drop a file on an open document, save an unedited file with an initials code set, insert a comment that contains the end of `titleStmt` and declare a role, and type a start tag. Each is one action in the browser.

### Milestone 2, edition boundary found by derivation

| Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- |
| C2.1 Edition out of the core | The import is flattened to `core/js`, and `source.js` with the SZD data moves to `edition/` behind `boot.js`, without a change of behaviour. `VERSION.json` and the hash list are written | TC-EDN-01, TC-EDN-06, TC-SEC-05 | The check `predecessor` returns the same bytes as the SZD editor at commit `2db102b` for the same scripted edits, and one changed byte in a core file turns the hash check red |
| C2.2 Derivation of the Hersch edition | The Hersch edition is set up on the core in a trial copy. Every change of a core file is recorded with its reason. The tool of the edition team stays untouched | Criterion 2 of the variant | The register of changes |
| C2.3 Derivation of editions from outside | A public, freely licensed TEI edition of historical accounts with page images and a public, freely licensed TEI language corpus ([breadth of the core](variant-common-core.md#breadth-of-the-core)) are each set up by a coding agent with an empty configuration. The corpus has no page images, so the facsimile check applies to the accounts only. One arm derives from the core, the other copies and rebuilds the SZD editor, as the Hersch editor came about. A script of the harness measures both | Criteria 3 and 4 | The record per arm: the file opens, saving without an edit returns the same bytes, three given annotations yield their expected files, a page turn shows the right image, the core is unchanged. Beside it the lines of own code, the places that needed a change of the core, and the tool calls |
| C2.4 Slots from the register | Each recorded place becomes a slot of the edition module or a correction of the core, among them English interface texts with overrides, the authority service, the kinds of dialog and the facsimile source | TC-EDN-02, TC-EDN-05, TC-EDN-07, TC-FAC-01, TC-REG-01, TC-EDT-02 | The derivations of C2.2 and C2.3 are repeated without a change of a core file |
| C2.5 Schema set and acceptance | Every entry runs, fallback entries, the checks an acceptance requires. With the operator's decision, XSD and Schematron from the schema runtime of the frozen application | TC-VAL-02, TC-VAL-03 | A set with two entries reports two results |
| C2.6 Network and files beside the document | The Content Security Policy from the declared hosts, known fields of an image description, the document list under the check of the address parameter, proposals bound to their document, limits and duplicate identifiers, write permission per file | TC-SEC-01, TC-SEC-03, TC-SEC-04, TC-PRO-01 | A request of the test edition to an undeclared host fails the check |
| C2.7 Test edition and default edition | A small neutral edition for the checks with freely licensed data and marked provenance, and the default edition without a folder | TC-EDN-03, TC-FID-02, uses 1 and 2 of the variant | The operations of the test edition yield their expected files |
| C2.9 Public page | The page of the core with the default edition and the list of editions, which links to the published site of each and starts with Stefan Zweig Digital. It is built and shown locally, and publication belongs to milestone 3 | [Public page](variant-common-core.md#public-page) | A new entry needs a change of the list only, and every link opens the named edition |
| C2.8 Candidate | `core/tools/check.mjs` as the one command with a run summary in which a skipped check is a failure, the listing of requirements without a check, a check for each requirement that no other package names, with a correction and its regression test where that check finds a deviation, the remaining modules of the library layer, the size measurement on a named machine, the Firefox download path, and the register in which every public statement points to its evidence | TC-NFR-01, TC-NFR-02, TC-NFR-04, TC-NFR-05, TC-EDT-01, TC-EDT-03, TC-SAV-01, TC-SAV-06, TC-TEAM-01 | The mandatory check passes without a skip |

C2.1 precedes the derivations, and C2.4 follows them. C2.5 and C2.6 do not depend on the derivations. C2.9 precedes the candidate in C2.8.

### Milestone 3, independent repetition and release

1. A fresh context with an empty configuration and a clone of the candidate repeats every check, plants faults of its own and writes expected files of its own. Where an LLM of another family is available, it takes this step, because a builder and an examiner of the same family can share a misreading of the specification.
2. The operator examines a hand sample of fixed size, drawn with a seed before the candidate stands.
3. The derivation trial is repeated on editions drawn with a seed from a public list. A run that needs a change of the core counts as a gap of the core.
4. The list of deviations leads to a second candidate and a complete repetition.
5. hersch-teiCrafter takes over the core in its own repository, agreed with its team. szd-teiCrafter has taken it over after package C2.1 ([breadth of the core](variant-common-core.md#breadth-of-the-core)) and receives the released version.
6. A new `SECURITY.md` for the core. The operator then publishes the [public page](variant-common-core.md#public-page) at the public address, with tag and release. The SZD tool has taken over the core by then (after package C2.1), so the page links to an edition that runs on it.
