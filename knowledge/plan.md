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
updated: 2026-12-14
language: en
related: [project, architecture, specification, testing, wenzelsbibel, derivation, views, journal, INDEX]
---

# Plan

The product is the editor core under [`core/`](../core/README.md), specified in the [specification](specification.md) and described in the [architecture](architecture.md). The application under `docs/` stays published and unchanged until the public address is decided, and the [source-first rebuild](#rebuild-phase) under `src/` is paused. The sections from [Completed](#completed) onward describe that application and are harvested and removed with the operator's yes.

## Direction decided on 2026-12-14

The operator adopted the [variant of one editor core for editions](variant-common-core.md) in its main point: the product is formed from the SZD editor. The variant states the [goal with its completion criteria](variant-common-core.md#goal-and-completion) and the [decisions](variant-common-core.md#decisions) taken the same day. Five reviews of the starting state and a second round in which the reviewers answered each other led to the requirements of the specification. Five critical reviews of the resulting documents (architecture, repository structure, requirements, evaluation, method) then changed the order of work: reproduced defects are corrected before instruments are built, and the edition boundary is found by deriving editions instead of being designed beforehand ([journal](journal.md)).

## Milestones of version 1.0

Version 1.0 is reached in three milestones. A work package is cut so that one coding session completes it. A correction closes with a regression test that failed before the correction. Where the Wenzelsbibel editor needs the same module, it is written here once and copied there at a named commit ([architecture](architecture.md#library-layer)).

- **Milestone 1, safe starting state.** Every reproduced defect that can change a document without a deliberate edit is corrected, and the checks of the core run in the workflow of the repository.
- **Milestone 2, edition boundary found by derivation.** The SZD edition leaves the core, the Hersch edition and one edition from outside are derived in trial copies, and every place where a derivation had to change a core file becomes a slot of the edition module or a correction of the core.
- **Milestone 3, independent repetition and release.** A context that built nothing repeats the checks on a clean clone with criteria fixed beforehand, the derivation trial is repeated, and the operator publishes.

### Milestone 1, safe starting state

| Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- |
| C1.1 Checks in the workflow | A job runs the unit tests and the browser check of `core/test/` with a pinned browser version. The steps that test `src/` are named after `src/` | Mandatory check | A run of the workflow on main |
| C1.2 Scanner | `lib/xmlscan.js` with the ranges that are not markup and the sequential attribute reader, and `lib/escape.js`. The role declaration, the attribute setter and the header readers become its callers, and a parser confirms each result in the test | TC-SEC-02, TC-SAV-03 | Tests with a comment that contains the end of `titleStmt`, an attribute value that contains `$` and an attribute name inside another value. Each failed before the correction |
| C1.3 Save path | Saving an unchanged text writes nothing. The step before saving runs inside the error handling, a global handler shows errors, the check before the write runs, and the bytes are read back | TC-SAV-02 to TC-SAV-05, TC-SAV-07, TC-FID-03 | Tests with an unedited file and an initials code set, and with a lone surrogate. Each failed before the correction |
| C1.4 No automatic completion, strict opening | The completing extensions leave the editor, invisible characters are shown, and a dropped file takes the opening path | TC-FID-04, TC-FID-05 | Typing a start tag writes exactly its characters, and a drop leaves the open text unchanged |
| C1.5 Line endings inside an edit | Wrapping and unwrapping write their tags as point changes | TC-FID-06 | A test with deviating line endings inside the selection |
| C1.6 Time limits | Validation and the patterns of the registry run in a worker with a time limit | TC-VAL-04 | A test with a pattern that backtracks catastrophically |
| C1.7 Fidelity over a first corpus | The independent comparison in Python with lxml, bound to the core through the four functions of the [architecture](architecture.md#checks), over public TEI files whose licence is checked per file | TC-FID-01 | The run, and its failure on a planted normalisation |

The operator can trigger each reproduced defect once by hand before and after its correction: drop a file on an open document, save an unedited file with an initials code set, insert a comment that contains the end of `titleStmt` and declare a role, and type a start tag. Each is one action in the browser.

### Milestone 2, edition boundary found by derivation

| Package | Work | Requirements | Closing evidence |
| --- | --- | --- | --- |
| C2.1 Edition out of the core | The import is flattened to `core/js`, and `source.js` with the SZD data moves to `edition/` behind `boot.js`, without a change of behaviour. `VERSION.json` and the hash list are written | TC-EDN-01, TC-EDN-06, TC-SEC-05 | The check `predecessor` returns the same bytes as the SZD editor at commit `2db102b` for the same scripted edits, and one changed byte in a core file turns the hash check red |
| C2.2 Derivation of the Hersch edition | The Hersch edition is set up on the core in a trial copy. Every change of a core file is recorded with its reason. The tool of the edition team stays untouched | Criterion 2 of the variant | The register of changes |
| C2.3 Derivation of an edition from outside | A public, freely licensed TEI edition with page images, of another genre than letters and philosophical writings, is set up by a coding agent with an empty configuration. One arm derives from the core, the other copies and rebuilds the SZD editor, as the Hersch editor came about. A script of the harness measures both | Criteria 3 and 4 | The record per arm: the file opens, saving without an edit returns the same bytes, three given annotations yield their expected files, a page turn shows the right image, the core is unchanged. Beside it the lines of own code, the places that needed a change of the core, and the tool calls |
| C2.4 Slots from the register | Each recorded place becomes a slot of the edition module or a correction of the core, among them English interface texts with overrides, the authority service, the kinds of dialog and the facsimile source | TC-EDN-02, TC-EDN-05, TC-EDN-07, TC-FAC-01, TC-REG-01, TC-EDT-02 | The derivations of C2.2 and C2.3 are repeated without a change of a core file |
| C2.5 Schema set and acceptance | Every entry runs, fallback entries, the checks an acceptance requires. With the operator's decision, XSD and Schematron from the schema runtime of the frozen application | TC-VAL-02, TC-VAL-03 | A set with two entries reports two results |
| C2.6 Network and files beside the document | The Content Security Policy from the declared hosts, known fields of an image description, the document list under the check of the address parameter, proposals bound to their document, limits and duplicate identifiers, write permission per file | TC-SEC-01, TC-SEC-03, TC-SEC-04, TC-PRO-01 | A request of the example edition to an undeclared host fails the check |
| C2.7 Example edition and default edition | A neutral edition with freely licensed data and marked provenance, and the default edition without a folder | TC-EDN-03, uses 1 and 2 of the variant | The operations of the example edition yield their expected files |
| C2.8 Candidate | `core/tools/check.mjs` as the one command with a run summary in which a skipped check is a failure, the listing of requirements without a check, the remaining modules of the library layer, the size measurement on a named machine, the Firefox download path, and the register in which every public statement points to its evidence | TC-NFR-02, TC-NFR-04, TC-NFR-05 | The mandatory check passes without a skip |

C2.1 precedes the derivations, and C2.4 follows them. C2.5 and C2.6 do not depend on the derivations.

### Milestone 3, independent repetition and release

1. A fresh context with an empty configuration and a clone of the candidate repeats every check, plants faults of its own and writes expected files of its own. Where an LLM of another family is available, it takes this step, because a builder and an examiner of the same family can share a misreading of the specification.
2. The operator examines a hand sample of fixed size, drawn with a seed before the candidate stands.
3. The derivation trial is repeated on editions drawn with a seed from a public list. A run that needs a change of the core counts as a gap of the core.
4. The list of deviations leads to a second candidate and a complete repetition.
5. szd-teiCrafter and hersch-teiCrafter take over the core in their own repositories. The move of the Hersch tool is agreed with its team.
6. A new `SECURITY.md` for the core, the public address, tag and release, carried out by the operator.

## Completed

The refactoring that makes the base derivable is complete. The Wenzelsbibel code, styles and examples live in `docs/js/projects/wenzelsbibel/` behind one entry file, and a workspace registry, the only route by which workspace code reaches the generic editor under `docs/js/editor/`, answers the generic editor's questions about installed projects. [Architecture](architecture.md#project-workspaces) holds the resulting module map and workspace fields, the [journal](journal.md) records the decisions taken on the way, and [derivation](derivation.md) states how a derived version builds on the base.

The generic code and tests still carry project-specific parts. [Derivation](derivation.md#base-coupling-a-derivation-meets) holds the one list of that coupling, and removing an entry would change the frozen application and needs the operator's yes.

## Open decisions in the base

| Decision | Needed before | Recommendation |
| --- | --- | --- |
| Whether the bottom inspector (forms from a field table) and the register autocomplete built for the wenzelsbibel-teiCrafter editor become generic base components | No blocking dependency | Generic base components, project field tables and labels stay in that editor |
| Phase selection for a Schematron entry in the schema set, replacing the rewrite of `defaultPhase` in the workspace's review action | No blocking dependency | Add as a generic schema-set option |
| Whether `knowledge/wenzelsbibel.md` stays in the base now that the Wenzelsbibel code lives in its project folder and the edition's own editor carries its own knowledge base | No blocking dependency | Operator decision. The document describes the Wenzelsbibel workspace of the frozen application, which the edition's own editor does not use |
| Where the confirmer identity of accepted model proposals is set; today only the review dialog sets the reviewer identity that confirmation records, and a project-level or toolbar setting would make it reachable before the first confirmation | No blocking dependency | Operator decision |
| How a free-text reviewer identity is handled, since an identity containing whitespace is split into several `resp` tokens on confirmation | No blocking dependency | Operator decision; the dialog asks for a URI or TEI pointer, so a check at input is one option |
| Whether confirmations are dated, which needs a serialisation decision between an `xml:id` on the construct plus a `revisionDesc/change` and undated acceptance as today | Any claim that the file dates a confirmation | Operator decision |

## Operator decisions from the workshop audit

The [decision to pause the rebuild](specification.md#rebuild-paused-2026-11-05) stands. The choice of `docs/` as the product that came with it is superseded by the [variant](variant-common-core.md). The [journal](journal.md#2026-11-05--decided--rebuild-paused-the-legacy-application-is-the-product) records the earlier reasons.

The [decision to publish the SZD standalone editor](journal.md#2026-11-10--compacted--maintenance-check-against-the-repository-state) is separate from deployment. The operator controls repository visibility and Pages. The base gallery currently supplies no launch link for that case.

The questions below concern the frozen application and wait while it stays unchanged. For the core the save gate is settled by the [variant](variant-common-core.md#decisions), which withdraws the recommendation of the first row.

| Question | Yes | No | Evidence |
| --- | --- | --- | --- |
| Keep Save and Download bound to a current valid schema result in the base? | Keep the current output gate and preserve unfinished work in Working copy. A schema result does not record editorial review. | Allow saving in every validation state, with the state visible and an explicit confirmation. | [Output contract](project.md#output-trust-boundary); the [Save decision for the separate source-first core](specification.md#open-decision-on-save) is also open. |
| Present teiCrafter in the workshop as an editor to try and as a model for one's own tool, rather than as a fork template? | Present the editor and the manifest workflow, with links to code adaptations. | Present a fork template with a step-by-step fork guide. | The [README](../README.md#open-an-edition-project) documents a setup that requires no fork. The workshop site text lives outside this repository. |
| Accept a Node and npm version range in `npm run verify`, keeping the exact pin only for `npm run evaluate:editorial` and CI? | Contributors and forks can run the gate with any Node 24 release. | Every gate keeps the exact pin. | `test/verify.mjs` refuses any version but 24.13.0 and 11.6.2; every gate step passed under Node 24.20.0 in the audit run |
| Keep the model features on by default on the public site? | Without a key nothing is sent, and the dialog says that a key is needed. | The public build hides them until a user switches them on. | `FEATURES.llmOnRamp` and the per-user setting in `docs/js/utils/constants.js`; the audit found no request without a key |
| Change the generated-draft banner to say that the whole document is model-generated, instead of marking each element violet? | The banner is accurate for the document-level provenance the file records. | Record and mark provenance per element. | `generated-provenance.js` writes `resp="#ai"` on the root only; the banner says that AI output is marked violet |
| Keep resolving staged metadata input on output while unparseable XML source blocks it? | The output transaction applies staged input that applies cleanly, as [architecture](architecture.md#output-and-file-operations) states. | Every staged input needs an explicit Apply before output. | The audit saw a staged title enter the download and a broken XML edit block it |
| Keep the editor in a light colour scheme? | Keep the current editor theme. | Check every editor surface in the dark scheme and opt the editor in. | Only the start page opts in ([design](design.md#public-start-page)); the contrast proof covers dark muted text only. |

## Open defects in the base

These defects of the frozen application under `docs/` are known and stay uncorrected while it is frozen. A correction needs the operator's decision to change the published application.

- Check remaining raw metadata labels outside the common header paths and clipping of long annotation rows. The [reading surface](design.md#reading-surface) supports keyboard selection inside a reading. The shared authority form checks typed identifiers for shape only.
- At 800 by 600 pixels the facsimile pane stacks under the reading pane and leaves about three lines of text.
- In a collection, the reference check resolves the bare fragments of the Wenzelsbibel image annotations against the image file itself and blocks Download, although the [Wenzelsbibel contract](wenzelsbibel.md) resolves image zones, word ranges and related register entries against the attached codex and registers. Two browser scenarios of the Wenzelsbibel workspace fail for this reason. The correction needs an operator decision between a declared workspace exception for these pointers and the general rule without exception, which would make every collection with the real image annotations undeliverable. The decision depends on whether the Wenzelsbibel workspace stays in the base, because the edition's own editor no longer uses it ([derivation](derivation.md#wenzelsbibel-standalone-editor)).
- The Firefox browser scenarios that restore staged input after a reload fail intermittently, under several workers and also in serial runs. After a failed reload the empty editor lists no checkpoint, so the record written before the reload is missing then; whether the write is still queued at unload or later removed is not established.

## Rebuild phase

The [rebuild decision](specification.md#rebuild-paused-2026-11-05) leaves `src/` as a tested core library without an application shell. It writes nothing into `docs/`. The steps below are dormant and require a new decision to resume. They do not authorize a Pages migration, retirement of the current application or removal of its tests or knowledge documents.

The comparison of prototypes A, B and C is complete. The editor is A's source view plus a hidden-markup text level on the same `EditorState`, and [views](views.md) owns the evidence, the reasons and the list of what carries over. Automatic closing tags are switched off in `src/editor/xml-editor.ts`.

1. Build the app shell on `src/` with the three use cases, targeting [architecture](architecture.md), [specification](specification.md), [design](design.md), [views](views.md) and `src/app/`. The shell takes over from prototype A, at revision `9ae6534`, the problem gutter (`problemLine`, `problemExtensions`), the proposal state and widget (`proposals`, `ProposalWidget`), `applyCanonical`, and the format and discard dialogs (`openFormatDialog`, `confirmDiscard`), and saves through `src/io/open-save.ts` so that F.8 holds. The proposal widget must not shift the editor horizontally when it scrolls. A browser check of the shell takes over the assertions of `prototypes/a-code/check.mjs` on the selection colour and line wrapping ([testing](testing.md#source-first-library-checks)).
2. Build the text level on the same state: extend `src/editor/markup-levels.ts` with the reading typography of `prototypes/c-hybrid/c-hybrid.css`, entity colours from `entityOf` in `src/core/element-facts.ts`, block layout and token spacing that keeps word-level TEI readable, and C's keyboard model (`items`, `focusItem`, `focusMarkAt`) where marks stay focusable. `caretOffset` from `prototypes/c-hybrid/c-hybrid.ts` maps a click in decoded text to a raw offset.
3. Build focus by folding: an outline beside the editor from `buildOutline` in `src/core/outline.ts` with B's tree rendering and keys (`renderTree`, `treeItem`, `moveTreeFocus`, `activate` in `prototypes/b-focus/b-focus.ts`), a focus command that folds everything outside the chosen unit (specification S.9), and B's "Go to line" link for a well-formedness error outside the visible part.
4. Make the default folds work on large documents: `foldStructure` in `src/editor/structural-fold.ts` gives the parser a 2000 ms budget that the Wenzelsbibel codex exceeds, so the folds have to follow the incremental parse.
5. Add a dark colour scheme for the editor surfaces through the design tokens.
6. Decide whether schema errors block Save (the open decision in the [specification](specification.md#open-decision-on-save)).

A correction in `src/` that building the prototypes showed to be needed: add a token-based highlight style to `src/editor/`, because the default highlight style misses contrast on the secondary surface. Prototype paths in this list refer to revision `9ae6534`, the last commit containing `prototypes/`.
