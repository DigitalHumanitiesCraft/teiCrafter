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

The operator adopted the [variant of one editor core for editions](variant-common-core.md) in its main point: the product is formed from the SZD editor. The variant states the [goal with its completion criteria](variant-common-core.md#goal-and-completion) and the [decisions](variant-common-core.md#decisions) taken the same day. Five reviews of the starting state, each through one lens (security, extensibility, maintainability, data safety, evaluation), and a second round in which the reviewers answered each other led to the requirements of the specification and to the order below ([journal](journal.md)).

## Milestones of version 1.0

Version 1.0 is reached in three milestones. A work package is cut so that one coding session completes it. It closes with the named evidence, and its check has been shown to fail on the named fault before the function it examines is built or corrected. A package of milestone 2 starts only when the instrument that examines it exists.

- **Milestone 1, instruments.** Every check of the [mandatory check](specification.md#mandatory-check) exists, has been shown red on a planted fault and green on its control. Checks that fail on the starting state are recorded as failing with the deviation they show. No behaviour of the editor changes, apart from the corrections the instruments need to run at all.
- **Milestone 2, examined candidate.** Every requirement of the specification is built, the [known deviations](specification.md#known-deviations-of-the-starting-state) are corrected, the SZD and Hersch editions run on the core, and the mandatory check passes without a skipped check. The trace check shows no requirement without a check.
- **Milestone 3, independent repetition and release.** A context that built nothing repeats all checks on a clean clone with criteria sealed beforehand, the adaptation trial runs in full, and the operator publishes.

### Milestone 1, instruments

| Package | Work | Closing evidence | Fault that must turn it red |
| --- | --- | --- | --- |
| C1.1 Run summary | `core/tools/check.mjs` as the one command, with a summary of executed, passed and skipped checks, corpus checksum and commit. A workflow runs it for `core/` | The summary of a run on a clean clone | A skipped test |
| C1.2 Named browser cases | The browser check cut into `node:test` cases with a server of its own and without the image and authority services, taking over the test frame of the Wenzelsbibel editor | Every assertion of the former script lives in a named case, and the cases run with the network blocked | A request to a foreign host |
| C1.3 Corpus | Selection rule, feature matrix and manifest of the [public corpus](specification.md#public-corpus), committed before the first run, with the licence of every file checked | The manifest, and a script that reports uncovered cells | An empty cell of the matrix |
| C1.4 `fidelity` | The independent comparison in Python with lxml bound to the core through the four functions of the [architecture](architecture.md#checks), over the corpus | Run over the corpus, recorded as failing where the starting state closes tags or writes a record without a change | Normalised line endings, a removed byte order mark |
| C1.5 `scanners-agree` | A hostile corpus (commented tags, CDATA, attribute values that hold `>` or text that reads as an attribute) and a test that runs every reader of the core over it | The cases of the role declaration and of the attribute replacement are recorded as failing | A reader that ignores comments |
| C1.6 `fidelity-handles` | Opening, saving and reading back through real handles of the origin private file system | The case passes for the unchanged file | A swallowed carriage return |
| C1.7 `core-manifest` and `structure` | `VERSION.json`, `MANIFEST.sha256` over core and vendored files, and the structure check of imports | Both checks pass on the starting state after the move of C1.8 | One changed byte, a forbidden import |
| C1.8 Edition behind the boundary | `source.js` and the edition data move into `edition/` behind `api.js` and `boot.js`, without a change of behaviour | The named browser cases pass unchanged | An import of the edition outside the composition root |
| C1.9 `trace` | Identifiers of the specification in the names of the checks, and a script that builds the matrix of requirements and checks | The matrix, with every gap listed as a package of milestone 2 | A requirement without a check and without an entry in the list of exceptions |
| C1.10 Sealed protocol | The protocol of the evaluation: measures, thresholds, sampling rules and seeds for the task trial, the adaptation trial and the comparison, committed before milestone 2 begins | The commit precedes every function commit of milestone 2 | Not applicable. The order of the commits is the evidence |

### Milestone 2, examined candidate

| Package | Work | Requirements | Closing evidence | Fault that must turn it red |
| --- | --- | --- | --- | --- |
| C2.1 Library layer, scanner | `lib/xmlscan.js` with the sequential attribute reader, `lib/escape.js`. Every reader becomes its caller | TC-SEC-02 | `scanners-agree` passes | An attribute name inside another attribute value |
| C2.2 Library layer, bytes and header | `lib/bytes.js`, `lib/diff.js`, `lib/header.js`, `lib/pages.js` | TC-FID-01, TC-SAV-06 | Unit tests and `fidelity-handles` pass | A role declaration written into a comment |
| C2.3 Operations | `lib/operations.js`: every action and programmatic edit is planned with its declared ranges. An oracle in Python compares ranges and difference | TC-FID-02, TC-FID-06 | The oracle passes over the hostile corpus for every operation | An operation that writes outside its ranges |
| C2.4 Save path | Nothing to save, the check before the write, reading back, error handling around the whole path, the global error handler | TC-SAV-01 to TC-SAV-07, TC-FID-03 | Cases for the unedited file with a code set, the lone surrogate and a hook that returns malformed XML | An editor record without a change |
| C2.5 No automatic completion, strict opening | The completing extensions leave the editor, invisible characters are shown, a dropped file takes the opening path | TC-FID-04, TC-FID-05 | Typing a start tag writes exactly its characters, and a drop leaves the text unchanged | An automatically closed tag |
| C2.6 Workers | `lib/worker-client.js` with time limits, patterns of the edition in the worker, the validator behind its interface | TC-VAL-01, TC-VAL-04, TC-VAL-05, TC-SAV-07 | `hostile-input` passes | A pattern with catastrophic backtracking |
| C2.7 Schema set and acceptance | Every entry runs, fallback entries, the checks an acceptance requires. With the operator's decision, XSD and Schematron from the schema runtime of the frozen application | TC-VAL-02, TC-VAL-03 | A set with two entries reports two results | A second schema that did not run |
| C2.8 Declaration | `edition.schema.json`, the problems with key, reason and hint, the default edition, the declared core contract | TC-EDN-01 to TC-EDN-03, TC-EDN-06 | `edition-config` passes for the default edition | An unknown key, and the message names it |
| C2.9 Data forms | Facsimile source, registers and authorities with the lookup switch, roles and editor record, open work, dialogs of the core with the note dialog, marks of the text view, the rule for selections across markup, serialisation of new elements | TC-FAC-01, TC-REG-01, TC-EDT-02, TC-EDT-03 | Conformance run over the default and the example edition | A lookup field in the interface while the switch is off |
| C2.10 Labels and neutral core | English interface texts with overrides, no name or identifier of an edition in the core | TC-EDN-07 | A token test over the core | A German interface text in a core module |
| C2.11 Network and files beside the document | The Content Security Policy from the declared hosts, known fields of an image description, the document list under the check of the address parameter, proposals bound to their document, limits and duplicate identifiers, write permission per file | TC-SEC-01, TC-SEC-03, TC-SEC-04, TC-PRO-01 | `network-boundary` passes with the policy active | A request of the example edition to an undeclared host |
| C2.12 Example edition | A neutral edition with freely licensed data and marked provenance, and `edition-task` on it | Use 1 and use 2 of the variant | `edition-task` passes | A hook that writes outside the declared range |
| C2.13 Composition root | The edition-neutral parts leave `app.js` | TC-EDN-04 | The structure check states that the root holds wiring only, and the browser cases pass unchanged | An import of the edition in another module |
| C2.14 Hooks | The worker for `hooks.js`, the announcement in the interface | TC-EDN-05 | A hook that reads header facts runs, and one that throws leaves saving intact | A hook that reaches a file handle |
| C2.15 SZD edition | The SZD edition as a folder on the core, without `hooks.js` | Criterion 2 of the variant | No difference outside the edition folder, conformance run passes | A changed core file |
| C2.16 Hersch edition | The Hersch edition as a folder, with the corrections of its editor taken into the core. The move itself is agreed with its team | Criterion 2 | As C2.15, with at most the hook that reads header facts | A changed core file |
| C2.17 Harness of the adaptation trial | A run with an empty configuration directory, a write-protected core, the check run by the harness, and the record of transcript, changed paths, declared hosts, created code and questions. One trial run, among them one with an instruction planted in the edition material | Criterion 3 and 4 | The record of the trial run | A write attempt in the core |
| C2.18 Task trial and statements | Simulated editors in roles set by limits of information and input on the example edition, a walk through each task, the heuristic review, the accessibility check, reported as a log of obstacles. The comparison with other tools and the register in which every public statement points to its evidence | Criteria 6 and 7, TC-NFR-04, TC-NFR-05 | The log, the comparison and the register | A statement without evidence |
| C2.19 Candidate | The size measurement on a named machine, the Firefox download path, the release candidate | TC-NFR-02, TC-NFR-04 | The mandatory check passes without a skip, and the trace matrix shows no unexplained gap | Any red check |

Dependencies: C2.1 precedes C2.2 and C2.3, C2.3 precedes C2.4, C2.8 precedes C2.9, C2.11, C2.12 and C2.14, and C2.13 follows C1.2. C2.15 and C2.16 follow C2.9 and C2.10.

### Milestone 3, independent repetition and release

1. A fresh context with an empty configuration, a clone of the candidate and the sealed protocol repeats every check, plants faults of its own and writes an oracle of its own.
2. The operator examines a hand sample.
3. The adaptation trial runs in the number fixed in the protocol, on editions drawn with a seed from a public list. A run that needs a change of the core counts as a gap of the core.
4. A trial update to a core version with a withdrawn key shows that the check names the key.
5. The list of deviations leads to a second candidate and a complete repetition.
6. Taken up here as settings that are off by default: recovery of unsaved work, and the offer of the library layer to the Wenzelsbibel editor.
7. A new `SECURITY.md` for the core, the public address, tag and release, carried out by the operator.

## Completed

The refactoring that makes the base derivable is complete. The Wenzelsbibel code, styles and examples live in `docs/js/projects/wenzelsbibel/` behind one entry file, and a workspace registry, the only route by which workspace code reaches the generic editor under `docs/js/editor/`, answers the generic editor's questions about installed projects. [Architecture](architecture.md#project-workspaces) holds the resulting module map and workspace fields, the [journal](journal.md) records the decisions taken on the way, and [derivation](derivation.md) states how a derived version builds on the base.

The generic code and tests still carry project-specific parts. [Derivation](derivation.md#base-coupling-a-derivation-meets) holds the one list of that coupling, and removing an entry is base work under the rule of the [specification](specification.md#legacy-application-as-derivable-base-2026-10-10).

## Open decisions in the base

| Decision | Needed before | Recommendation |
| --- | --- | --- |
| Whether the bottom inspector (forms from a field table) and the register autocomplete built for the wenzelsbibel-teiCrafter fork become generic base components | No blocking dependency | Generic base components, project field tables and labels stay in the fork |
| Phase selection for a Schematron entry in the schema set, replacing the rewrite of `defaultPhase` in the workspace's review action | No blocking dependency | Add as a generic schema-set option |
| Whether `knowledge/wenzelsbibel.md` stays in the base now that the Wenzelsbibel code lives in its project folder and the fork carries its own knowledge base | No blocking dependency | Operator decision; the document describes the base's Wenzelsbibel workspace as long as that workspace is installed here |
| Where the confirmer identity of accepted model proposals is set; today only the review dialog sets the reviewer identity that confirmation records, and a project-level or toolbar setting would make it reachable before the first confirmation | No blocking dependency | Operator decision |
| How a free-text reviewer identity is handled, since an identity containing whitespace is split into several `resp` tokens on confirmation | No blocking dependency | Operator decision; the dialog asks for a URI or TEI pointer, so a check at input is one option |
| Whether confirmations are dated, which needs a serialisation decision between an `xml:id` on the construct plus a `revisionDesc/change` and undated acceptance as today | Any claim that the file dates a confirmation | Operator decision |

## Operator decisions from the workshop audit

The [decision to pause the rebuild](specification.md#rebuild-paused-2026-11-05) settled which application to develop. The [journal](journal.md#2026-11-05--decided--rebuild-paused-the-legacy-application-is-the-product) records why.

The [decision to publish the SZD standalone editor](journal.md#2026-11-10--compacted--maintenance-check-against-the-repository-state) is separate from deployment. The operator controls repository visibility and Pages. The base gallery currently supplies no launch link for that case.

The questions below remain open. Each can be answered with yes or no. The recommendation is the yes; the reasons and the evidence follow it.

| Question | Yes (recommended) | No | Evidence |
| --- | --- | --- | --- |
| Keep Save and Download bound to a current valid schema result in the base? | Keep the current output gate and preserve unfinished work in Working copy. A schema result does not record editorial review. | Allow saving in every validation state, with the state visible and an explicit confirmation. | [Output contract](project.md#output-trust-boundary); the [Save decision for the separate source-first core](specification.md#open-decision-on-save) is also open. |
| Present teiCrafter in the workshop as an editor to try and as a model for one's own tool, rather than as a fork template? | Present the editor and the manifest workflow, with links to code adaptations. | Present a fork template with a step-by-step fork guide. | The [README](../README.md#open-an-edition-project) documents a setup that requires no fork. The workshop site text lives outside this repository. |
| Accept a Node and npm version range in `npm run verify`, keeping the exact pin only for `npm run evaluate:editorial` and CI? | Contributors and forks can run the gate with any Node 24 release. | Every gate keeps the exact pin. | `test/verify.mjs` refuses any version but 24.13.0 and 11.6.2; every gate step passed under Node 24.20.0 in the audit run |
| Keep the model features on by default on the public site? | Without a key nothing is sent, and the dialog says that a key is needed. | The public build hides them until a user switches them on. | `FEATURES.llmOnRamp` and the per-user setting in `docs/js/utils/constants.js`; the audit found no request without a key |
| Change the generated-draft banner to say that the whole document is model-generated, instead of marking each element violet? | The banner is accurate for the document-level provenance the file records. | Record and mark provenance per element. | `generated-provenance.js` writes `resp="#ai"` on the root only; the banner says that AI output is marked violet |
| Keep resolving staged metadata input on output while unparseable XML source blocks it? | The output transaction applies staged input that applies cleanly, as [architecture](architecture.md#output-and-file-operations) states. | Every staged input needs an explicit Apply before output. | The audit saw a staged title enter the download and a broken XML edit block it |
| Keep the editor in a light colour scheme? | Keep the current editor theme. | Check every editor surface in the dark scheme and opt the editor in. | Only the start page opts in ([design](design.md#public-start-page)); the contrast proof covers dark muted text only. |

## Open defects in the base

These defects of the published editor under `docs/` are known and not yet corrected. Each is a bug fix or an accessibility repair, which the [specification](specification.md#legacy-application-as-derivable-base-2026-10-10) admits in the base.

- Check remaining raw metadata labels outside the common header paths and clipping of long annotation rows. The [reading surface](design.md#reading-surface) supports keyboard selection inside a reading. The shared authority form checks typed identifiers for shape only.
- At 800 by 600 pixels the facsimile pane stacks under the reading pane and leaves about three lines of text.
- In a collection, the reference check resolves the bare fragments of the Wenzelsbibel image annotations against the image file itself and blocks Download, although the [Wenzelsbibel contract](wenzelsbibel.md) resolves image zones, word ranges and related register entries against the attached codex and registers. Two browser scenarios of the Wenzelsbibel workspace fail for this reason. The correction needs an operator decision between a declared workspace exception for these pointers and the general rule without exception, which would make every collection with the real image annotations undeliverable. The decision depends on whether the Wenzelsbibel workspace stays in the base, because the edition's own editor no longer uses it ([derivation](derivation.md#wenzelsbibel-standalone-editor)).
- The Firefox browser scenarios that restore staged input after a reload fail intermittently, under several workers and also in serial runs. After a failed reload the empty editor lists no checkpoint, so the record written before the reload is missing then; whether the write is still queued at unload or later removed is not established. The failures appeared at revision `ad9eccf` already and more often after the second audit round in repeated serial runs.

## Rebuild phase

The [rebuild decision](specification.md#rebuild-paused-2026-11-05) leaves `src/` as a tested core library without an application shell. It writes nothing into `docs/`. The steps below are dormant and require a new decision to resume. They do not authorize a Pages migration, retirement of the current application or removal of its tests or knowledge documents.

The comparison of prototypes A, B and C is complete. The editor is A's source view plus a hidden-markup text level on the same `EditorState`, and [views](views.md) owns the evidence, the reasons and the list of what carries over. Automatic closing tags are switched off in `src/editor/xml-editor.ts`.

1. Build the app shell on `src/` with the three use cases, targeting [architecture](architecture.md), [specification](specification.md), [design](design.md), [views](views.md) and `src/app/`. The shell takes over from prototype A, at revision `9ae6534`, the problem gutter (`problemLine`, `problemExtensions`), the proposal state and widget (`proposals`, `ProposalWidget`), `applyCanonical`, and the format and discard dialogs (`openFormatDialog`, `confirmDiscard`), and saves through `src/io/open-save.ts` so that F.8 holds. The proposal widget must not shift the editor horizontally when it scrolls. A browser check of the shell takes over the assertions of `prototypes/a-code/check.mjs` on the selection colour and line wrapping ([testing](testing.md#source-first-core-checks)).
2. Build the text level on the same state: extend `src/editor/markup-levels.ts` with the reading typography of `prototypes/c-hybrid/c-hybrid.css`, entity colours from `entityOf` in `src/core/element-facts.ts`, block layout and token spacing that keeps word-level TEI readable, and C's keyboard model (`items`, `focusItem`, `focusMarkAt`) where marks stay focusable. `caretOffset` from `prototypes/c-hybrid/c-hybrid.ts` maps a click in decoded text to a raw offset.
3. Build focus by folding: an outline beside the editor from `buildOutline` in `src/core/outline.ts` with B's tree rendering and keys (`renderTree`, `treeItem`, `moveTreeFocus`, `activate` in `prototypes/b-focus/b-focus.ts`), a focus command that folds everything outside the chosen unit (specification S.9), and B's "Go to line" link for a well-formedness error outside the visible part.
4. Make the default folds work on large documents: `foldStructure` in `src/editor/structural-fold.ts` gives the parser a 2000 ms budget that the Wenzelsbibel codex exceeds, so the folds have to follow the incremental parse.
5. Add a dark colour scheme for the editor surfaces through the design tokens.
6. Decide whether schema errors block Save (the open decision in the [specification](specification.md#open-decision-on-save)).

A correction in `src/` that building the prototypes showed to be needed: add a token-based highlight style to `src/editor/`, because the default highlight style misses contrast on the secondary surface. Prototype paths in this list refer to revision `9ae6534`, the last commit containing `prototypes/`.
