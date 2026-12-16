---
title: Open work in the frozen application and the paused library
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
status: archived
created: 2026-12-14
updated: 2026-12-16
language: en
related: [project, architecture, specification, testing, wenzelsbibel, derivation, views, journal, INDEX]
---

# Open work in the frozen application and the paused library

This document concerns the frozen application under `docs/` and the paused library under `src/`, not the editor core. The application stays published and unchanged until version 1.0 of the core replaces it at the public address, and a change needs the operator's yes. The library is a tested set of modules without an application shell, and its steps need a new decision to resume. The work on the core stands in the [plan](../plan.md).

## Completed

The refactoring that makes the base derivable is complete. The Wenzelsbibel code, styles and examples live in `docs/js/projects/wenzelsbibel/` behind one entry file, and a workspace registry, the only route by which workspace code reaches the generic editor under `docs/js/editor/`, answers the generic editor's questions about installed projects. [Architecture](application-architecture.md#project-workspaces) holds the resulting module map and workspace fields, the [journal](../journal.md) records the decisions taken on the way, and [derivation](../derivation.md) states how a derived version builds on the base.

The generic code and tests still carry project-specific parts. [Derivation](application-derivation.md#base-coupling-a-derivation-meets) holds the one list of that coupling, and removing an entry would change the frozen application and needs the operator's yes.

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

The [decision to pause the rebuild](library-specification.md#rebuild-paused-2026-11-05) stands. The choice of `docs/` as the product that came with it is superseded by the [variant](../variant-common-core.md). The [journal](../journal-archive.md#2026-11-05--decided--rebuild-paused-the-legacy-application-is-the-product) records the earlier reasons.

The [decision to publish the SZD standalone editor](../journal-archive.md#2026-11-10--compacted--maintenance-check-against-the-repository-state) is separate from deployment. The operator controls repository visibility and Pages. The base gallery currently supplies no launch link for that case.

The questions below concern the frozen application and wait while it stays unchanged. For the core the save gate is settled by the [variant](../project.md#fixed-decisions), which withdraws the recommendation of the first row.

| Question | Yes | No | Evidence |
| --- | --- | --- | --- |
| Keep Save and Download bound to a current valid schema result in the base? | Keep the current output gate and preserve unfinished work in Working copy. A schema result does not record editorial review. | Allow saving in every validation state, with the state visible and an explicit confirmation. | [Output contract](application-project.md#output-trust-boundary); the [Save decision for the separate source-first core](library-specification.md#open-decision-on-save) is also open. |
| Present teiCrafter in the workshop as an editor to try and as a model for one's own tool, rather than as a fork template? | Present the editor and the manifest workflow, with links to code adaptations. | Present a fork template with a step-by-step fork guide. | The [README](../../README.md#open-an-edition-project) documents a setup that requires no fork. The workshop site text lives outside this repository. |
| Accept a Node and npm version range in `npm run verify`, keeping the exact pin only for `npm run evaluate:editorial` and CI? | Contributors and forks can run the gate with any Node 24 release. | Every gate keeps the exact pin. | `test/verify.mjs` refuses any version but 24.13.0 and 11.6.2; every gate step passed under Node 24.20.0 in the audit run |
| Keep the model features on by default on the public site? | Without a key nothing is sent, and the dialog says that a key is needed. | The public build hides them until a user switches them on. | `FEATURES.llmOnRamp` and the per-user setting in `docs/js/utils/constants.js`; the audit found no request without a key |
| Change the generated-draft banner to say that the whole document is model-generated, instead of marking each element violet? | The banner is accurate for the document-level provenance the file records. | Record and mark provenance per element. | `generated-provenance.js` writes `resp="#ai"` on the root only; the banner says that AI output is marked violet |
| Keep resolving staged metadata input on output while unparseable XML source blocks it? | The output transaction applies staged input that applies cleanly, as [architecture](application-architecture.md#output-and-file-operations) states. | Every staged input needs an explicit Apply before output. | The audit saw a staged title enter the download and a broken XML edit block it |
| Keep the editor in a light colour scheme? | Keep the current editor theme. | Check every editor surface in the dark scheme and opt the editor in. | Only the start page opts in ([design](application-design.md#public-start-page)); the contrast proof covers dark muted text only. |

## Open defects in the base

These defects of the frozen application under `docs/` are known and stay uncorrected while it is frozen. A correction needs the operator's decision to change the published application.

- Check remaining raw metadata labels outside the common header paths and clipping of long annotation rows. The [reading surface](application-design.md#reading-surface) supports keyboard selection inside a reading. The shared authority form checks typed identifiers for shape only.
- At 800 by 600 pixels the facsimile pane stacks under the reading pane and leaves about three lines of text.
- In a collection, the reference check resolves the bare fragments of the Wenzelsbibel image annotations against the image file itself and blocks Download, although the [Wenzelsbibel contract](wenzelsbibel-workspace.md) resolves image zones, word ranges and related register entries against the attached codex and registers. Two browser scenarios of the Wenzelsbibel workspace fail for this reason. The correction needs an operator decision between a declared workspace exception for these pointers and the general rule without exception, which would make every collection with the real image annotations undeliverable. The decision depends on whether the Wenzelsbibel workspace stays in the base, because the edition's own editor no longer uses it ([derivation](../derivation.md#wenzelsbibel-standalone-editor)).
- The Firefox browser scenarios that restore staged input after a reload fail intermittently, under several workers and also in serial runs. After a failed reload the empty editor lists no checkpoint, so the record written before the reload is missing then; whether the write is still queued at unload or later removed is not established.

## Rebuild phase

The [rebuild decision](library-specification.md#rebuild-paused-2026-11-05) leaves `src/` as a tested core library without an application shell. It writes nothing into `docs/`. The steps below are dormant and require a new decision to resume. They do not authorize a Pages migration, retirement of the current application or removal of its tests or knowledge documents.

The comparison of prototypes A, B and C is complete. The editor is A's source view plus a hidden-markup text level on the same `EditorState`, and [views](library-views.md) owns the evidence, the reasons and the list of what carries over. Automatic closing tags are switched off in `src/editor/xml-editor.ts`.

1. Build the app shell on `src/` with the three use cases, targeting [architecture](../architecture.md), [specification](../specification.md), [design](application-design.md), [views](library-views.md) and `src/app/`. The shell takes over from prototype A, at revision `9ae6534`, the problem gutter (`problemLine`, `problemExtensions`), the proposal state and widget (`proposals`, `ProposalWidget`), `applyCanonical`, and the format and discard dialogs (`openFormatDialog`, `confirmDiscard`), and saves through `src/io/open-save.ts` so that F.8 holds. The proposal widget must not shift the editor horizontally when it scrolls. A browser check of the shell takes over the assertions of `prototypes/a-code/check.mjs` on the selection colour and line wrapping ([testing](application-testing.md#source-first-library-checks)).
2. Build the text level on the same state: extend `src/editor/markup-levels.ts` with the reading typography of `prototypes/c-hybrid/c-hybrid.css`, entity colours from `entityOf` in `src/core/element-facts.ts`, block layout and token spacing that keeps word-level TEI readable, and C's keyboard model (`items`, `focusItem`, `focusMarkAt`) where marks stay focusable. `caretOffset` from `prototypes/c-hybrid/c-hybrid.ts` maps a click in decoded text to a raw offset.
3. Build focus by folding: an outline beside the editor from `buildOutline` in `src/core/outline.ts` with B's tree rendering and keys (`renderTree`, `treeItem`, `moveTreeFocus`, `activate` in `prototypes/b-focus/b-focus.ts`), a focus command that folds everything outside the chosen unit (specification S.9), and B's "Go to line" link for a well-formedness error outside the visible part.
4. Make the default folds work on large documents: `foldStructure` in `src/editor/structural-fold.ts` gives the parser a 2000 ms budget that the Wenzelsbibel codex exceeds, so the folds have to follow the incremental parse.
5. Add a dark colour scheme for the editor surfaces through the design tokens.
6. Decide whether schema errors block Save (the open decision in the [specification](library-specification.md#open-decision-on-save)).

A correction in `src/` that building the prototypes showed to be needed: add a token-based highlight style to `src/editor/`, because the default highlight style misses contrast on the secondary surface. Prototype paths in this list refer to revision `9ae6534`, the last commit containing `prototypes/`.
