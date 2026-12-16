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

Milestone 1 is closed. Every package and every autonomous defect of it was examined by an independent read-only reader, the job `core` of the workflow runs the unit tests, the browser cases and the fidelity comparison with its planted normalisations on every push ([testing](testing.md#what-runs-today)), and the indentation that Enter adds became a named exception of TC-FID-04 on 2026-12-16 ([session decision](project.md#decisions-of-the-session)). The remaining defects stand in the [known deviations](specification.md#known-deviations-of-the-starting-state), and the [journal](journal.md) records what the reviews found.

The job of the workflow that evaluates the frozen application fails in browser scenarios of that application, which its [open defects](frozen/application-plan.md#open-defects-in-the-base) name. The core does not cause it.

## Next steps

The order of milestone 2 is the order of work, in five steps.

1. (A) The SZD edition leaves the core, with what the separation needs.
2. (B) szd-teiCrafter takes over the separated core, and the maintainer accepts the SZD edition there once.
3. (C) What an account book needs, then the dry run on the Jane Addams Financial Documents, then the maintainer's trial with the Wheaton day book.
4. (D) What a corpus needs, then the ParlaMint trial.
5. (E) The candidate, then milestone 3 and version 1.0.

## Decisions needed later

Each with its options in the [specification](specification.md#open-decisions-of-the-core):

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
| C1.1 Checks in the workflow | Job `core` with unit tests, browser cases and fidelity comparison | Mandatory check | A run on main |
| C1.2 Scanner | `lib/xmlscan.js` and `lib/escape.js` for every writer | TC-SEC-02 | A comment holding the end of `titleStmt`, `$` in a value, a name inside a value |
| C1.3 Save path | Nothing written without change, checked and read back | TC-SAV-02 to 05, TC-SAV-07, TC-FID-03 | An unedited file, a lone surrogate |
| C1.4 No completion, strict opening | No added characters, one opening path, UTF-16 refused | TC-FID-03 to 05 | A typed start tag, a drop, UTF-16 without byte order mark |
| C1.5 Line endings inside an edit | Tags written as point changes | TC-FID-06 | Mixed line endings in a selection |
| C1.6 Time limits | Checks in a worker with a limit | TC-VAL-01, TC-VAL-04 | A catastrophic pattern, an unanswered check |
| C1.7 Fidelity over a first corpus | Independent comparison in Python with lxml ([architecture](architecture.md#checks)) | TC-FID-01 | Red on a planted normalisation |
| C1.8 Text view on the scanner | Bounds and mark offsets from the scanner, pasted text examined | TC-SEC-02 | `<body>` in the document type declaration, a pasted control character |

The maintainer can trigger each reproduced defect once by hand before and after its correction: drop a file on an open document, save an unedited file with an initials code set, insert a comment that contains the end of `titleStmt` and declare a role, and type a start tag. Each is one action in the browser.

### Milestone 2, edition boundary found by derivation

The packages derive from the [conceptual model](architecture.md#conceptual-model), and the [report](../reports/core-model-inventory-2026-12-16.md#packages) names for each the place in the code and the test that fails today. C2.1 moves without a change of behaviour, so that the comparison with the SZD editor stays meaningful, and each generalisation follows in a package of its own. The packages of step C are built against small fixtures of their own and the dry-run material, and no Wheaton edition is built before the maintainer's trial.

| Step | Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- | --- |
| A | C2.10 Interface | Header, tooltips, document list and reading version on branch `editor-header` ([design](design.md#operator-feedback)) | TC-NFR-05 | Full browser run, seen on desktop and phone |
| A | C2.1 Edition out of the core | `core/js`, `source.js` and SZD data to `edition/`, rules reach the worker as data, `VERSION.json` and hash list | TC-EDN-01, TC-EDN-06, TC-SEC-05 | `predecessor` equals `2db102b`, no core module imports `edition/` |
| A | C2.11 Guide | First guide for building one's own editor, corrected after each trial | Proof 3 | The dry run follows it alone |
| A | C2.4 Slots of the separation | English labels, SZD registers and lobid host in the edition, folding by decomposition, text roles and mark styles, required attributes for open work | TC-EDN-02, TC-EDN-05, TC-EDN-07, TC-REG-01, TC-VAL-06 | Default edition without German, `Ωμηρος` found, a styled `measure`, a `measure` without `@quantity` is open work |
| A | C2.5 Schema set and acceptance | Every entry runs, fallback, required checks, note and roles of acceptance from the edition | TC-VAL-02, TC-VAL-03 | Two entries, two results, no German note under the default edition |
| B | Takeover | szd-teiCrafter replaces its editor with the core and its edition folder | Proof 1 | The maintainer accepts the SZD edition |
| B | C2.12 Test refactoring | Compact tests in the [direction](testing.md#direction-for-the-refactoring) set | Mandatory check | Each fault of a removed test turns another red |
| C | C2.14 Mark card and value editors | Five value editors replace the dialog kinds, every mark editable, all TEI dates | TC-EDT-02, TC-EDT-06, TC-EDT-07, TC-EDT-08 | `@quantity` changed in the text view, `--09-11` accepted |
| C | C2.15 Registers in the document | Header lists as registers | TC-REG-02 | A `taxonomy` entry offered |
| C | C2.16 Cells | `cell` role with separator, one child of `choice` | TC-EDT-05 | Cells apart in a table fixture |
| C | C2.17 Local page images | `graphic` from an opened folder, pages counted with the scanner | TC-FAC-01, TC-FAC-02, TC-SEC-03 | Second page shows its image, a `pb` in a comment is no page |
| C | C2.18 Size of named files | `size-check.mjs` takes a named file | TC-NFR-04 | A report for a file of the order of a megabyte |
| C | C2.3 Account book | Dry run on the Jane Addams Financial Documents, then the maintainer's Wheaton trial ([trial editions](derivation.md#account-book)) | Proofs 2 and 3 | Record of observations, saving changes only the edits |
| D | C2.19 Passages and token proposals | Ranges of complete elements, proposals that set attributes | TC-EDT-03, TC-PRO-01 | Two `w` wrapped in `name`, `@lemma` proposed |
| D | C2.20 Direction and all texts | Direction per block, visual caret, `@join`, every `text` of every member | TC-EDT-09, TC-EDT-10, TC-SEC-02 | Hebrew aligned right, second member shown |
| D | C2.13 Language corpus | The ParlaMint trial ([trial editions](derivation.md#language-corpus)) | Proof 2 | Record of observations as in C2.3 |
| E | C2.6 Network and files | Content Security Policy, image description fields, limits, duplicates, write permission per file | TC-SEC-01, TC-SEC-03, TC-SEC-04, TC-PRO-01 | A request to an undeclared host fails |
| E | C2.7 Test and default edition | Neutral test edition with marked provenance, default edition without folder | TC-EDN-03, TC-FID-02 | Operations yield their expected files |
| E | C2.9 Public page | Default edition and list of editions, drafted on branch `core-start-page` ([public page](project.md#public-page)) | Public page | Every link opens its edition |
| E | C2.8 Candidate | `core/tools/check.mjs`, a check for each requirement no other package names, the remaining library modules, Firefox download, register of public statements | TC-NFR-01, TC-NFR-02, TC-EDT-01, TC-SAV-01, TC-SAV-06, TC-TEAM-01 | The mandatory check passes without a skip |

For the dry run the record fixed on 2026-12-14 holds. The file opens, saving without an edit returns the same bytes, three given annotations yield their expected files and the core is unchanged, with the lines of own code, the places that needed a change of the core and the tool calls beside it. The dry-run file has no facsimile, so the page check of that record waits for the maintainer's trial. Each observation of a trial ends as a correction of the guide, a slot, a correction of the core or a recorded rejection. The Hersch edition (C2.2) follows [after version 1.0](#after-version-10).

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
- The Hersch edition (C2.2) is set up on the core in a trial copy, every change of a core file is recorded with its reason, and hersch-teiCrafter takes over the core in its own repository, agreed with its team.
- A person from outside repeats the opening of a file of their own by following the README.
