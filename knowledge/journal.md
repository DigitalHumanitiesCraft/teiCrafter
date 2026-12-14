---
title: teiCrafter Decision Journal
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Journal
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/journal
status: active
created: 2026-02-05
updated: 2026-12-14
language: en
topics: ["[[Decision Log]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, integration, worked-examples, wenzelsbibel, plan]
---

# teiCrafter Decision Journal

The entries record the triggers, decisions and reasons that explain teiCrafter's development, in reverse chronological order. Integrated, Corrected and Rejected identify substantive transitions, Decided identifies a direction set without a received delta, and Compacted identifies maintenance of their provenance.

## Open

Received deltas awaiting verification and integration. Verify each source and current destination, integrate durable content into its owning document, record the source, destination and outcome in a journal entry, then remove the item here.

- Review of agent proposals in the SZD derivation diverges from the proposal layer. Received 2026-10-31. Source: szd-teiCrafter, ADR-015 and ADR-016 in `knowledge/specification.md`, `js/proposals.js`, `js/review.js` (commit e9e761d). Target: [data.md](data.md) (acceptance encoding, around the paragraph on `urn:teicrafter:proposal:accepted`) and [derivation.md](derivation.md) (case register, open question on the save gate and provenance departures). The SZD derivation lets LLM agents work beside the editor and loads their annotations as a proposal file, reviewed one by one. Accepting writes `resp="#resp-agent-annotation #resp-editor-review"` pointing to two `respStmt` in `titleStmt`, following the provenance contract of zbz-ocr-tei (E131 there), and writes no `@ana` acceptance token and no reviewer URN. Proposals stay outside the text until decided, so a saved file never holds an undecided one. The base appends `urn:teicrafter:local-reviewer` and `urn:teicrafter:proposal:accepted:%23ai`. Decide whether the base aligns, keeps its form, or records the difference as a derivation case. The proposal file format (`teicrafter-proposals/0.2`, described in `knowledge/data.md` of szd-teiCrafter) is a candidate for a shared format.
- Further generic findings of the SZD derivation. Received 2026-10-31. Source: szd-teiCrafter, `knowledge/journal.md` entries of 2026-10-31. Target: generic modules of the base under `docs/js/editor/`, which is developed as the product since 2026-11-05, with the requirement in the base specification, and `src/` only if the rebuild resumes. Selections may span empty line-break elements, so a name broken across lines becomes one element (`lineBreakPattern` in `js/actions.js`). The date parser reads German, English, French and Roman forms and completes incomplete dates from a document date as inferred (`js/dates.js`). Unlinked marks count as open work. Each of these was found by LLM agents annotating through the editor, a way of testing an editor that may serve the base as well.

## 2026-12-14 | Decided | Specification, architecture and three milestones of the core

The operator asked for a refactoring of the knowledge, for reviews that make the software secure, extensible and maintainable, and for a plan in three milestones. Explorations compared the three edition editors, read the portable parts of the frozen application and searched the literature on lossless editing, on TEI editors and on evaluation without users. Five reviewers then read the starting state under `core/` and the Wenzelsbibel editor, each through one lens, and answered each other in a second round. The [specification](specification.md) now states the requirements of the core with identifiers, the mandatory check with the fault that must turn each check red, and the [deviations of the starting state](specification.md#known-deviations-of-the-starting-state). The [architecture](architecture.md) describes the layout, the library layer, the save path and the trust boundaries, and the [plan](plan.md#milestones-of-version-10) cuts the work into packages for three milestones.

The second round settled these points. An edition is data: of the functions the three editors hold in their configuration, only the reading of header facts needs code, so code in an edition folder is a named exception that runs in a worker and returns no edits. Saving has one path with one check before the write, and when that check fails the text of the person is saved without the record, while an acceptance is never claimed. Saving an unedited file writes nothing. One scanner replaces the independent readers of the XML, because a comment or an attribute value in a document could redirect an edit. The extension points come after the browser check is cut into named cases, and the move of the edition behind one import surface comes first because it changes no behaviour. The hash comparison alone does not show that an adapting agent respected the core, so the adaptation trial records changed paths, created code, declared hosts and a run with a planted instruction.

Rejected: a test that normalises whitespace, because it could no longer see the fault the editor promises to exclude. Rejected for version 1.0: several files in the editor state, recovery of unsaved work in browser storage, and the Wenzelsbibel as an edition of the core. The reviewers did not agree on whether inserted elements should follow the block layout of an indented file, and the core inserts inline until that is decided for an edition. The correction of the [variant](variant-common-core.md#where-they-differ) follows from the comparison of the editors: no editor runs every entry of a schema set yet. `SECURITY.md` now says that it describes the application under `docs/`. The sections on the frozen application and on the library under `src/` stay below the new parts, and nothing was removed.

## 2026-12-14 | Corrected | Public statements, derivation register and reserved proposal attributes

A review of the repository from the position of an outside reader found public statements that no longer matched the facts. The start page presented the example letter without saying that its transcription and TEI structure are unreviewed machine output, so the caption, the licence notice and the gallery now say so. The example file itself is unchanged and still opens without the machine marking of the proposal layer, because its header records the origin in prose and not as a responsibility pointer. The [derivation register](derivation.md#case-register) described the Wenzelsbibel editor as a fork that merges the base and the SZD editor as private. The Wenzelsbibel repository has started from a copy of the SZD editor since 2026-11-06 and shares no history with the base, and the SZD repository is public, so the register, the gallery and the overview now describe both as standalone editors. The broader questions this raises for the derivation contract are not decided here. `SECURITY.md` now states where each provider receives the key and what the custom endpoint accepts. A model proposal that supplied its own `resp` or `xmlns` attribute was applied with a duplicated or namespace-changing attribute. [Proposal application](architecture.md) now refuses it at the same boundary that refuses a forged acceptance marker, because provenance attributes belong to the editor.

## 2026-12-14 | Decided | Version 1.0 is reached without people from the editions

The operator decided that version 1.0 is examined completely before editors work with it, so that their time goes into judgement. The work of editors is examined for this version by simulated editors, a walk through each task and a heuristic review, and the [plan](plan.md#milestones-of-version-10) gives the order. Simulated editors are more patient than people and bring no habits, so the judgement whether editors work well with the editor stays with the editions after version 1.0.

## 2026-12-14 | Decided | Goal, completion criteria and the decisions of the core

The operator asked when teiCrafter and the Wenzelsbibel editor are finished and had everything settled that needs no other party. The [goal with seven completion criteria](variant-common-core.md#goal-and-completion) and [eleven decisions](variant-common-core.md#decisions) are now fixed, among them saving in every state, no automatic closing of tags, a schema set in which every entry runs, authority lookup as an edition setting that is off by default, and no model call from the browser. A first version of the criteria had been weakened by three faults that the revision removes: the maintainers would have examined their own work, a single agent run would have counted as evidence of adaptability, and evidence from the Wenzelsbibel editor would have counted for a core it does not run on. Three points stay [open](variant-common-core.md#open) because they need a later finding, an action of the operator or an explicit yes to a deletion.

## 2026-12-14 | Decided | The product is formed from the SZD editor

The operator decided that teiCrafter becomes one editor core for editions, formed from the SZD editor, after a review of the repository had shown that none of the three edition editors took a module of the application under `docs/` and that the public documentation describes a derivation model no project practises. An independent review of the [variant](variant-common-core.md) corrected its first draft: the agreement of the three editors is partly inherited, their differences are the actual work, and the present application already has configuration machinery that the core must first acquire. The alternatives of extracting a core from `docs/` and of resuming `src/` were set aside, because the edition teams change a static application themselves and no edition chose `docs/`. The SZD editor at commit `2db102b` was imported unchanged under [`core/`](../core/README.md) as the starting state. The decision of 2026-11-05 that `docs/` is the product is thereby superseded. The remaining decisions of the variant are open.

## 2026-12-14 | Corrected | Unreadable bare fragments in standalone output

The browser scenarios had failed since the reference changes of 2026-12-12 without a record. One cause was a regression: an unreadable expression in a bare fragment, such as the unfinished range of a draft image record, blocked Download of a single document, although [bare fragments are advisory in standalone XML](architecture.md#output-and-file-operations) and the editing phase of the image Schematron keeps unfinished records saveable. The reader now applies the advisory policy before it reports the unreadable expression, and the same expression into a named file still blocks. A second cause was a pager expectation that an earlier intended change to unit labels had left behind. The third cause, the image pointers of the Wenzelsbibel workspace inside a collection, is an [open defect](plan.md#open-defects-in-the-base) that waits for a decision.

## 2026-12-12 | Corrected | Scope of output checks

The README now distinguishes bare fragments in standalone XML from named self-links and collection targets. The [architecture](architecture.md) describes the supported pointer syntax and the limits of filename matching. This clarification changes no output rules.

## 2026-12-12 | Corrected | Filename spelling in TEI references

At `90380a6` the [reference reader](architecture.md#output-and-file-operations) treated `O_SZD.1079.TEI.XML#lost` as an unattached file. The same spelling difference let a merge remove a linked paragraph. The [regressions](testing.md#fidelity-and-adversarial-checks) now distinguish an exact path from a possible local alias. The latter requires correction because an archive reader can distinguish filenames that a local filesystem treats as identical.

## 2026-12-12 | Corrected | Merge and first-save references

The [previous review](#2026-12-12--corrected--output-evidence) exposed three differences between validated XML and safe delivery. The browser cases reproduced all three before correction. The [collection reader](architecture.md#output-and-file-operations) now protects linked paragraphs and refuses unresolved local expressions. [First save](integration.md#browser-files-and-deployment) refuses a name change that could redirect a link. Package capture no longer changes the active collection, so a failed ZIP request leaves the standalone download policy intact.

Independent counterexamples extended the [regressions](testing.md#fidelity-and-adversarial-checks) to synchronisation links, filename aliases, whole-file links and ambiguous relative paths. A resolved link to a different file must not protect an unrelated local ID. Escaped ampersands must remain literal. These checks cover named pointer forms and simulated folder handles. The edition team still judges which other pointer forms matter and whether a cross-page join is appropriate.

## 2026-12-12 | Corrected | Output evidence

The curation agent compared the project documents with `f351a2e` and found that the [project description](project.md#output-trust-boundary) treated schema success as sufficient. The [package case](../test/e2e/register-integrity.spec.js) shows why the collection check matters. The data and integration contracts now distinguish the files checked from those written.

The curation agent reproduced a separate transition in Chromium using the [standalone letter procedure](testing.md#fidelity-and-adversarial-checks). Download succeeded, Project package rejected the missing target and Download then rejected the same unchanged XML. Only the first action emitted a download event. This records observed behaviour, not an accepted rule.

An independent read-only reviewer also identified a missing `next` check, a first-save filename collision and the limits of the [automated handoff](testing.md#fidelity-and-adversarial-checks). The curation agent reproduced both reference failures in memory. TEI All accepted both XML members after the merge and the ZIP retained the broken pointer. With a simulated directory, the allocated name changed while the pointer still named the existing file. These findings limit the earlier claims. Neither establishes damage to user files or decides when joining paragraphs across pages is editorially appropriate.

## 2026-12-12 | Integrated | Letter and page index handoff

The earlier package checks at `bf33e92` used an annotated dateline. The [handoff procedure](../test/README.md#letter-and-page-index) adds the complete public letter with a generated page index. Independent in-memory inspection recovered the original letter unchanged and confirmed that an absent companion is outside the check. The browser case adds test links on a copy. The build failed from a source archive because runtime asset selection needs the Git index. A fresh local Git clone with cached dependencies resolved that setup issue. No runtime change was required.

The clean-clone verification passed with Node 24.13.0 and npm 11.6.2. The Node proof runner reported 116 passes and six skips. The separate mapping suite reported 13 passes and one skip. The Python harness used Python 3.11.9 and lxml 5.3.0. The CI combination of Python 3.12 and lxml 5.4.0 could not be reproduced from the offline cache.

## 2026-12-12 | Corrected | Attached references before output

At `2811679`, a merge checked only the active document. A link in `index.xml` could lose its target `letter.xml#b`. The package test expected inspection after the download request. Both live and package checks skipped filename-qualified self-links. The [output checks](architecture.md#output-and-file-operations) now run before delivery and the merge checks the disappearing ID before changing XML. The [regressions](testing.md#fidelity-and-adversarial-checks) reproduce the defect in test data. Independent review found an additional unchecked self-link under the derived Inline-GND filename. The single-file check now covers that name too. No loss of user data was observed.

## 2026-12-12 | Corrected | Page breaks at paragraph joins

Independent review also reproduced a merge that removed the starting ID of an `element(b/1)` pointer. The shared reference index now protects the starting ID in that form.

At `0e1f849`, Merge with previous selected the preceding paragraph across a page break and removed the entire interval as though it were whitespace. The public letter lost `pb/@facs="#surf_2"` while the surface, its graphic and all IDs survived. The live check found no broken target because it inspected only surviving pointers. Serialization reproduced the already damaged state. The earlier split-and-rejoin proof covered adjacent siblings without a milestone and the annotation exercise did not merge paragraphs. The [revised check](testing.md#fidelity-and-adversarial-checks) uses the source as its baseline. The milestone remains inside the joined paragraph rather than being reconstructed from the surface list.

## 2026-12-12 | Corrected | Facsimile failure and keyboard navigation

At 360 by 740 the viewer's error message fell below the visible panel. Removing its canvas while retaining the viewer could leave the next page detached. The failure path now disposes of the viewer and shows a compact status. Independent inspection also found lost focus after rebuilding context tabs and disabling a paging button. The [browser checks](testing.md#fidelity-and-adversarial-checks) distinguish the public letter's actual references from image rendering on a local fixture. No remote scans were requested from the archive.

## 2026-12-12 | Corrected | Project folder reopening and orphan detection

The [configured letter exercise](testing.md#fidelity-and-adversarial-checks) wrote the XML but left only the text file visible in Project. Successful saves now refresh the active project panel. The [setup](../docs/data/editor/hsa-7711/README.md) uses a separate working folder so the example remains unchanged. A baseline comparison alone missed targets already absent on opening. Live checks now use the same simple pointer syntax as package inspection and disclose reference problems separately from the schema result.

## 2026-12-12 | Corrected | Editing and review boundaries

Independent review identified a second source of unintended edits. Opening and committing a multiline correction without typing normalized internal CRLF. The browser check reproduced a spurious undo step and lost focus after a markup jump. Inline controls now compare against the initial browser value and navigation restores focus. Package reference inspection runs after the download request and cannot veto it. It still runs synchronously and may delay status feedback on large packages.

In the HSA 7711 reading check at 1280 by 800 and 360 by 740, the selection stayed visible and the local place identifier was distinguishable from a missing authority ID. The open annotation menu and inspector still cover following text. The narrow menu shows only part of its last visible action. The reading surface exceeds the density targets, especially on the narrow viewport. The check covered neither physical phone gestures nor comparison with a scan. See [the reproduction path](testing.md#fidelity-and-adversarial-checks).

The [edit matrix](testing.md#fidelity-and-adversarial-checks) exposed changed line endings outside a correction. The XML layer now preserves unchanged edge whitespace. Package output reports unresolved simple links between included documents without making them a new export condition. A proposal could supply its own acceptance marker and a review dialog could outlive its target. The [review path](architecture.md#annotation-and-review-projections) now rejects both cases. The letter exercise also exposed ambiguous unit and authority labels and a missing keyboard path into annotation. The [derivation notes](derivation.md) distinguish reusable code from project decisions.

## 2026-12-12 | Generic register integrity

A round-trip check showed that deleting a register entry could orphan a pointer to a child even when the XML remained well formed. Independent review also found that ambiguous targets could change the wrong record. The register now uses the shared XML editing safeguards and refuses ambiguous changes. The browser check distinguishes a schema-valid download from a recorded editorial review.

## 2026-11-14 | Compacted | Handoff inbox dissolved into the journal

The operator decided on 2026-11-14 that a Promptotyping repository keeps no `knowledge/handoff.md` and that the journal opens with what is open. The two open items of 2026-10-31 from the SZD derivation, on the proposal review encoding and on further generic findings, moved into `## Open` with their sources, targets and context, and `knowledge/handoff.md` was removed. Nothing was dropped. The action layer, the index, the derivation diagram and the `related:` lists now name `## Open`, while the dated reports under `reports/` keep their references to the former inbox.

## 2026-11-10 | Decided | Standing notice on the start page and in the README

The operator asked that every public demo of the research tools says on its first view and in the first paragraph of its README that it is an experiment, what it is, what it is not and where feedback belongs. The start page named the research preview only as a pill in the header that links to the Status section at the end of the page, and the README stated the preview without its limits for reuse or a place for feedback. The word research preview stays, because the project uses it throughout. A notice in plain text now stands under the lede of the start page, and the README paragraph on the research preview carries the same sentences. The sentence on what the editor does is the lede directly above the notice, so the notice does not repeat it. [Design](design.md) records the notice as part of the hero.

## 2026-11-10 | Compacted | Maintenance check against the repository state

A maintenance pass compared action layer and knowledge base with the repository at `b79104e`, which matches `origin/main`, so the audit corrections of 5 November are on the public site. The decision of 6 November to publish szd-teiCrafter stands in the [plan](plan.md#operator-decisions-from-the-workshop-audit) and is recorded here for provenance. Biome, both typechecks and the source-first tests passed, and `npm run verify` again stopped at its toolchain check under Node 24.20.0, the version question in the plan. Pages serves `main:/docs`, which also publishes `docs/data/editor/szd-mapping-local/README.md`, a development note with a local path; changing it touches the public site and was left to the operator.

## 2026-11-05 | Decided | Rebuild paused, the legacy application is the product

The workshop audit set the rebuild against further development of the published application as an operator question with costs and risks on both sides. The operator answered yes: the rebuild under `src/` pauses and `docs/` is developed as the product and stays the derivable base. The audit had shown that the published editor lost no bytes and that its defects were corrected in hours, while `src/` had no interface, the fork waited on the base and the standalone derivation had built a small editor without either. `src/` stays a tested core library; its dormant steps remain in the [plan](plan.md#rebuild-phase) so that a later decision can resume them. The other questions of the audit stay open.

## 2026-11-05 | Corrected | Knowledge curation against the repository state

A curation round compared the knowledge base with the repository at `9faf7d7`, whose six commits since `3d0c409` are not yet pushed, so the audit corrections in `docs/` are not on the public site. Biome, both typechecks and the source-first tests passed, and `npm run verify` stopped at its toolchain check under Node 24.20.0, as the plan's question on a version range describes. [Derivation](derivation.md#integration-traps) had said that the base deploys its Vite build. Pages serves `docs/` in the base as in the fork, and only the base's browser scenarios run against `dist/`. The SZD handoff item now targets derivation.md, which owns the case register since 2026-10-30, instead of integration.md. The index and testing.md point to the open operator decisions, with pause or continuation of the rebuild first among them, and to the version pin. The decisions themselves, the open defects and the handoff items are unchanged. No dated report in `reports/` records the runs of the workshop audit, and because `reports/` lies outside this round's write path, that gap is only reported.

## 2026-11-05 | Corrected | Reversible audit findings and operator questions

The operator asked for every open audit point to be split into what can be decided on technical grounds and what needs a decision. The technical group was corrected: double-click correction keeps the clicked word, a deep-linked example no longer hides the recovery offer, output buttons show their wait, well-formedness messages are readable and checked while typing, provider failures are sentences, and menus, dialogs and inline editing hand focus back. Pointer-dependent split actions stay disabled when the context menu opens from the keyboard, because a keyboard opening has no position to split at. The questions that change the product, the rebuild above all, are in the [plan](plan.md#operator-decisions-from-the-workshop-audit) with two options and evidence each.

## 2026-11-05 | Corrected | Audit findings before the workshop

A read-only audit of the published editor before the workshop of 9 and 10 November combined two independent scripted click-throughs, an accessibility audit and the existing gates. It found no loss of bytes and a working schema gate, but a keyboard trap in the XML source, text and focus colours below WCAG contrast, a raw JavaScript error for an empty or non-TEI file, provider requests without a time bound and middle dots as separators. The operator ordered these five corrected. Every load now refuses a file without one TEI or teiCorpus root with a message naming what it found, because only examples had been guarded and profile detection dereferenced the missing root. The focus ring moved from the brand gold, which reaches 1.9:1, to a darker token in the same warm family, so gold stays the fill of primary actions. Provider requests end after a generous bound that a long draft does not reach, and a user cancel stays distinct from the timeout. Each correction has a check that fails without it. The remaining findings are listed in the [plan](plan.md#open-defects-in-the-base); the SZD derivation turned out to be a private repository with a further editor derived from it, which [derivation](derivation.md#teicrafter-szd-standalone-editor) now records, and the README describes the three routes to an editor of one's own.

## 2026-10-30 | Decided | Start page with one public example and an editions gallery

The start page offered three equal actions in its hero, a placeholder screenshot whose description did not match the image, and no public example, because every built-in example was locked to local hosts. The operator agreed to one primary action, a named example, a real screenshot, the model path moved into the feature list, a status section and a gallery of the editions built on teiCrafter. The Stefan Zweig letter `o_szd.1079` is the public example because its CC BY licence permits redistribution, so a whitelist in `FEATURES.publicExamples` replaces the global lock for it alone; the Wenzelsbibel appears in the gallery as a description without a demonstration until the rights are cleared. The gallery reads its entries from `docs/data/derivations.json` rather than from the page, and a proof ties each entry to its case in [derivation](derivation.md#case-register) so that the two cannot drift. Dark mode came to the start page only, through `light-dark()` token values that pages opt into, because the editor's surfaces have not been checked in a dark scheme. The action layer had described the uploaded `dist/` artifact as if it were the publication; Pages serves `main:/docs` directly, which [integration](integration.md#browser-files-and-deployment) records and `CLAUDE.md` now states. [Design](design.md#public-start-page) owns the page's order.

## 2026-10-30 | Decided | View model of the source-first editor and removal of the prototypes

A browser evaluation compared prototypes A, B and C against the source fidelity requirements, real large documents and reading quality. A kept byte fidelity and one undo history and scaled to the Wenzelsbibel codex, B lost undo at every change of unit and could not open the codex within its own fidelity self-test, and C read best but lost undo after Apply and re-rendered the whole document per Apply. All three broke F.5 through the XML package's automatic closing tags. The operator decided for A as the source view plus a hidden-markup text level on the same editor state, and for removing the prototypes once their knowledge is in the base. [Views](views.md) owns the evidence and reasons, and the [plan](plan.md#rebuild-phase) the steps that carry the remaining parts into the shell. The small self-contained parts moved into `src/core/` with tests, automatic closing tags are off in the shared configuration, and the prototypes left the working tree with their source kept in Git at revision `9ae6534`. The question whether the Wenzelsbibel sample in `public/samples/` needs CRLF disappeared with the prototype checks that assumed it; the sample stays LF, byte-identical to its copy in `docs/data/editor/`, and the core tests use it as an LF document.

## 2026-10-30 | Corrected | Recovery storage for large documents, wrapping default and a CRLF sample

The recovery failure on the real Wenzelsbibel codex needed a storage change. Measured with the previous checkpoint format, the newer Chromium refused the write in a fresh in-memory context, which Playwright's default contexts and private windows use, while it accepted the same write in a persistent profile and the Chromium of the pinned Playwright accepted it in both. The failure therefore depends on the browser version and on the storage backing, and the earlier entry's attribution to the version alone was incomplete. A checkpoint now stores each document's XML once as a UTF-8 Blob, and the active project document shares the checkpoint's text, so the structured-clone value stays small and the newer Chromium accepts the codex in both backings. Restoring decodes with a fatal decoder that keeps a leading U+FEFF rather than through `Blob.text()`, which would drop it, and a text with an unpaired surrogate stays a string, because a Blob would replace the surrogate. Checkpoints in the previous format remain readable. Captures made while a write runs now wait in one batch where the latest capture of a session wins, so typing in the codex no longer queues a copy and a write per keystroke, and a document switch still awaits its own write. The operator decided that line wrapping stays off by default in the source view under `src/`, which [design](design.md#visual-identity-and-tokens) records. The prototype checks failed on CRLF because every committed revision of the Hersch sample carried LF; `text=auto eol=lf` had normalised the CRLF working file on commit. That sample is now committed with CRLF and exempt from normalisation. The Wenzelsbibel prototype sample has the same cause and stays open in the [plan](plan.md#open-decisions-in-the-base), because changing it was outside this order.

## 2026-10-30 | Corrected | Interface defects from a read-only review

A read-only UI review of the base and its derivations reported seven defects, each verified in the browser before the change. In the legacy editor the unsaved mark was a star generated inside the shortened file name, so it vanished when the document strip shared the toolbar row and had too little contrast; it is now the word unsaved beside the name. Ctrl or Cmd+S runs the Save action, the selection popover opens above the selection when only that side holds it and otherwise scrolls the pane so the selection stays visible, the footer status line wraps instead of being cut, and the view-mode toggle carries its description as accessible name. A failed recovery checkpoint was reported once in the footer and overwritten by the next status, with a doubled period from the browser message; it now stays named beside the file name until a later checkpoint succeeds. In the source-first core the selection colour and line wrapping moved into the shared CodeMirror configuration, because CodeMirror's base theme wins over application CSS unless the selector matches its specificity, which the prototypes had each patched separately. Wrapping stays off by default and is an operator decision in the [plan](plan.md#open-decisions-in-the-base). The recovery failure on the real Wenzelsbibel codex has a storage cause that the presentation change does not remove. A checkpoint carries the active XML twice, once at top level and once in the project collection, and Chromium serialises a string containing characters beyond Latin-1 at two bytes per character, so the codex yields a value of about four times its file size, above Chromium's IndexedDB value limit. The browser bundled with the repository's Playwright accepted that write, a newer Chromium refused it, so the failure depends on the browser version. Storing each document's XML once as a UTF-8 `Blob` is the proposed fix, recorded in the plan.

## 2026-10-30 | Corrected | Confirming person recorded on accepted model proposals

A fact check for a grant text reported that confirming a model proposal drops `@resp`. The code did not bear this out. `acceptProposal` already retained every origin pointer and recorded acceptance in `@ana`, and only comments in the proposal modules still described confirmation as dropping the marker. The check did expose a real gap, because the file recorded that a proposal was accepted but not who accepted it. `acceptProposal` now appends the configured reviewer identity to `@resp`, so origin and confirming person stand side by side in the serialised file, and the stale comments were corrected. Whether a confirmation is dated stays open in the [plan](plan.md#open-decisions-in-the-base), because a date per construct needs a serialisation decision. [Data](data.md#machine-provenance) owns the encoding.

## 2026-10-30 | Integrated | Derivation contract and curation audit

Two handoff items asked for one place of the derivation contract after the standalone derivation `szd-teiCrafter`, and for the corrections of a read-only curation audit. Both derivations were read without writing, `szd-teiCrafter` through its specification ADR-001 to ADR-011, plan, modules and vendored files, `wenzelsbibel-teiCrafter` through its action layer, architecture and integration. [Derivation](derivation.md) now owns the contract and a case register with the fork and the standalone form. It states as invariants only what both cases hold and leaves module library against forkable application, the build regime and the save gate open, because two cases support no rule there. The SZD case is registered as a standalone editor with its own modules rather than a copy of base modules, since only the validation runtime, the TEI All schema and recorded lessons were taken over. Checked against the code, the audit's claim that the generic editor still names projects holds for examples, detection, interchange, a draft link, a stylesheet link and one generic test, while the Wenzelsbibel traces in three core modules are comments only; the coupling list therefore lives in derivation.md and architecture and plan no longer claim the opposite. The plan became active with its prototype findings split into corrections and comparison observations, the type vocabulary of this journal gained Decided, and the index and action layer name both forms. Whether `wenzelsbibel.md` stays in the base is an operator decision recorded in the plan. The evidence is the two repositories' files and a byte comparison of their `tei_all.rng` with the base's.

## 2026-10-30 | Integrated | Technical findings from the SZD derivation

The handoff item from the standalone derivation `szd-teiCrafter` carried five findings that apply to the base, verified against its journal, `js/editor.js`, `js/iiif.js`, `js/gnd.js` and `test/browser-check.mjs`. [Architecture](architecture.md#source-first-core-under-src) now states that text leaves the editor through `sliceDoc()` and not `doc.toString()`, [design](design.md#visual-identity-and-tokens) that editor colours belong in an `EditorView.theme` on the tokens because CodeMirror's base styles sit outside the cascade layers, and [testing](testing.md#state-transition-regressions) that saving runs a pending debounced check first. [Integration](integration.md) records the GAMS IIIF manifest route for SZD and the weak lobid-gnd ranking of surname-only queries with the need for a project person register. The line-separator and byte-fidelity rules were already in the specification and are not repeated. The same review found that [plan.md](plan.md#completed) reports the decoupling as complete while `test/e2e/project-transition-safety.spec.js` still imports from the Wenzelsbibel project folder, so the plan now names that coupling as open.

## 2026-10-10 | Integrated | Base documents and code brought into step with the derivable base

An audit against the real files after the project-folder refactoring found the knowledge base describing the legacy application as retiring, fifteen links pointing at specification sections removed on 2026-10-04, a plan that was complete but marked active, a work order parked in the handoff inbox, and three places where a derivation still had to touch generic code. The specification now states that it covers the source-first core and names the revision 6d720a6 as the base's normative behaviour, the dead anchors point there, the plan records its completed steps and carries the rebuild phase that was in the inbox, and integration.md owns the derivation contract and the Pages fact. In the code, the built-in Wenzelsbibel examples moved into the workspace object as an examples field, the model source type lost its project name, and the generic form classes were renamed from the project prefix to ed-form so a derivation can tell generic and project styles apart. The project folder is now in the typecheck program, and the CI gate runs the source-first tests, its typecheck and Biome over src and prototypes. Verified with Biome, the typecheck, the source-first tests, the Wenzelsbibel proofs and the Wenzelsbibel, entries and witnesses browser suites in Chromium.

## 2026-10-10 | Integrated | Wenzelsbibel code moved into a project folder behind a workspace registry

The refactoring steps of [plan.md](plan.md) are implemented. The generic XML record helpers left the Wenzelsbibel namespace as `xml-records.js`, the generic `ed-wb-*` form classes moved into `editorial-forms.css`, the six Wenzelsbibel modules and the project stylesheet now live in `docs/js/projects/wenzelsbibel/`, and that folder's entry file exports one workspace object with detection, default schema set, panel, staged mode, draft TEI type and flags. A registry in the generic editor replaces the hard-wired references in the application, the manifest validator, the working copy, the project output controller, the PAGE import and the profile detection; registration happens lazily on first use so that proofs can import generic modules directly. The manifest keeps its path and declares no schema, because a user-granted project folder cannot reference schemas shipped with the application; the workspace default applies when a project declares none, and a declared set wins. The default-schema assertions in the project-controls proof now run through the registry instead of the removed `withWenzelsDefaults`; every other test change is an import path. Runtime stylesheet injection from the workspace object was tried and dropped, because the build inlines the small stylesheet as a data URL that the editor's style policy refuses, so `editor.html` links the moved file. Verified locally with Biome, the Wenzelsbibel proofs and the Wenzelsbibel browser suites in Chromium and Firefox; the full verify gate requires Node 24, which this machine lacks, so its remaining confirmation is the CI run.

## 2026-10-10 | Decided | The legacy application becomes the derivable base

The Wenzelsbibel edition project started on 2026-10-01 and expects a tool for its first meeting, and the operator wants project-specific versions of teiCrafter to be derived from a common base rather than built inside it. The source-first core under `src/` has no application shell, no manifest or workspace concept and no Schematron support, so it cannot carry a derivation yet, while the legacy application under `docs/` already runs the Wenzelsbibel workspace against the real codex. The decision is that the legacy application is the derivable base and the source-first rebuild continues as a parallel line until it carries an application; the retirement of `docs/` planned on 2026-10-04 is deferred to that point. A derivation is a Git clone with teiCrafter as upstream remote. To make the base derivable, the Wenzelsbibel code moves into a project folder, a workspace registry replaces the hard-wired references in the generic editor, and the manifest declares the schema set; the steps and their acceptance are in [plan.md](plan.md). The first derivation is `DigitalHumanitiesCraft/wenzelsbibel-teiCrafter`, which carries its own knowledge base; `wenzelsbibel.md` here keeps describing the base's implementation until the project folder exists.

## 2026-10-04 | Integrated | Shared modules extracted from the first prototype

Building the whole-document prototype showed which parts of a source-first editor are generic: offset translation, element folding, the element path, the formatter and the proposal splice. They moved into `src/`, together with lean ports of schema validation, file handling, the plain-text starter and the provider boundary, each without the manifest, schema-set and workspace machinery of the legacy modules. The operator rejected dimmed markup as a view level, so the source and reading levels remain. The specification was rewritten for the source-first product and keeps the save gate as an open decision. Runtime assets moved to `public/` for the standard Vite layout, with identical copies kept in `docs/` so the published legacy editor keeps working until the Pages source changes. Prototypes B (focus viewport with outline) and C (rendered text with markup as inline marks) were started for comparison. The app shell, the retirement of `docs/` and the comparison of the three prototypes remain open in the [handoff](#2026-11-14--compacted--handoff-inbox-dissolved-into-the-journal).

## 2026-10-04 | Decided | Refocus on a source-first TEI XML editor

A review of the whole repository against the operator's product statement showed that the specification had made the reading projection the home surface and the XML source a fallback, and that almost every module loaded at boot served a project-specific cluster rather than the three use cases the operator names: create TEI from plain text, edit an existing TEI XML, read a TEI XML, with well-formedness and schema validation throughout and model proposals as an optional layer. The decision is to rebuild around the source view as the primary surface on a code-editor component with element-level folding, and to retire the reading, workspace, project, annotation and authority clusters once the new editor covers open, edit and save. The byte-faithful core (`tei-document.js`, the UTF-8 boundary, offset splices) is kept unchanged because it already imports nothing from those clusters. Three viewer prototypes under `prototypes/` test how source work can feel: whole document with structural folding (built), a focus viewport with outline and breadcrumb, and a hybrid text view with markup as inline marks (both pending). The first prototype exposed that the code editor counts a CRLF as one position and joins lines with LF, so offset translation between editor positions and raw string offsets belongs in the shared editor module before anything else is built on it.

## 2026-10-02 | Integrated | HEDIT demo path checked

A protocol run before the Heidelberg workshop confirmed that the `o_szd.1079` conversion reproduces the shipped demo file and that the editor passes it through the TEI All output gate unchanged. Two consequences stay outside the code. Public users reach the example only by opening the file, because examples are gated to local development, and the recorded role proposals confuse dates, places and line spans in ways the mapping view leaves to the editor. The [run report](../reports/hedit-demo-run-2026-10-02.md) holds the observations.

## 2026-09-19 | Integrated | Close the local mapping contract

Final review of the source-mapping view found that browser line-ending normalization, restored confirmations and editor draft identity needed explicit contracts. Source-offset conversion and working-copy validation now share testable helpers; stale browser writes and contradictory absent values are refused. The editor preserves a distinct mapping draft identity, and the regular verification gate includes the mapping checks. [Testing](testing.md#local-szd-mapping-checks) links the executed evidence. The [architecture](architecture.md#local-szd-source-mapping) owns persistence and handoff; the frozen experiment and scholarly reference approval remain separate.

## 2026-09-19 | Integrated | Local source mapping from frozen proposals

The request to inspect and correct recorded SZD extraction proposals led to a local page-level mapping view with exact source selections and explicit confirmation. Keeping frozen proposals separate from editorial decisions preserves the experiment while allowing corrections to become an anchored TEI draft. The view continues through the existing editor so that draft review and output validation share its established boundary. [Architecture](architecture.md#local-szd-source-mapping) owns the data path and [specification](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md#local-szd-mapping-contract) records the limited scholarly scope.

## 2026-09-19 | Integrated | Complete SZD research draft boundary

The research-pipeline refactoring requested complete-document export with exact stand-off evidence and real editor round trips. The existing native span and provenance contracts support this exchange without an application adapter. A source payload can preserve upstream variants, but deliberate editor mutations require explicit upstream reconciliation because schema validity does not update source fingerprints. [Integration](integration.md) records this boundary and [testing](testing.md) records the opt-in complete-object browser scenario.

## 2026-09-11 | Compacted | Decision provenance

The user requested a complete knowledge refresh after the editorial implementation. Repeated session accounts had obscured decisions behind intermediate status and copied contracts. This journal was compacted from the clean [e6e58d0 baseline](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/e6e58d05cb6d527c96e6b95c3e59855d495b374a/knowledge/journal.md), retaining causal decisions and their corrections while routing maintained behavior to its owners. The [documentation report](../reports/documentation-report-2026-09-11.md) records the disposition and verification. Git preserves the full earlier wording.

## 2026-09-11 | Corrected | The Process Inbox has an independent purpose

The review against the Promptotyping convention exposed a gap in the July handoff decision. Dated reports preserve observations, whereas received changes need a live place to await source checking and integration. The adopted [Process Inbox](#2026-11-14--compacted--handoff-inbox-dissolved-into-the-journal) gives those inputs an explicit source, target and context; processed inputs leave a journal record and are removed. This corrects the earlier treatment of journal and reports as sufficient for every handoff function. The [index](INDEX.md) and [repository instructions](../CLAUDE.md) own the resulting routing and maturity contract.

## 2026-09-11 | Integrated | Bounded entry and witness workspaces

The user requested completion of entry management, witness editing and batch operations. The chosen workspaces reuse the source-preserving session and expose fields with a defined inverse into XML. Duplication requires collision-free identifiers and remapped internal references; deletion and batches must resolve exact targets before applying. Witness reading follows explicit attribution and discloses missing or ambiguous evidence. A convenient form cannot establish a scholarly relationship absent from the source. [Specification](specification.md) and [design](design.md) carry the maintained editing and preview contracts; the [editorial completion report](../reports/editorial-completion-2026-09-11.md) records the integrated evaluation.

## 2026-09-11 | Integrated | Persistent project collections and complete delivery

The Wenzelsbibel workflow showed that switching among a codex, image annotations and registers was insufficient when reopening could lose companion state. Linked documents became a recoverable collection with file-specific settings and resources. A project package requires every XML file to pass its effective schema set; any failed or stale result prevents complete delivery. Native writes retain their file-scoped boundary. The decision separates preservation of unfinished research work from authorization of a shared output artifact. [Data](data.md) defines the formats and [integration](integration.md) their external-file boundary.

## 2026-09-11 | Corrected | Restoration preserves identity before checkpointing

Integration checks found drafts inheriting another file's schema, delayed switches overlooking intervening edits, and Working copy restoration creating duplicate or incomplete checkpoints. File identity and its settings must precede automatic persistence; restoration must finish before a checkpoint represents the recovered document. Delayed loads and switches must still belong to the captured session and project state. A successful write can misrepresent work when its identity and contents come from different moments. [Architecture](architecture.md) owns this ordering contract.

## 2026-09-11 | Corrected | References require encoded evidence

Independent review exposed free Bible references represented as undeclared canonical references, image ranges ending on non-word elements, and structural checks overlooking descendant identifiers, encoded URI fragments or duplicate attributes. The corrected contract refuses ambiguous operations and preserves source findings for explicit editorial resolution. A free reference remains distinct from a declared canonical-reference system. Well-formed TEI alone cannot establish referential correctness within an edition. [Wenzelsbibel](wenzelsbibel.md) and [specification](specification.md) own the accepted reference rules.

## 2026-09-11 | Integrated | Validation remains exact on large sources

Real codex work exposed expensive repeated inventory scans and cold schema compilation. Source-derived caches and a dedicated validation worker were adopted without reducing the configured schema set. Reuse of a successful output decision is limited to identical XML and the complete identical schema dependency graph, captured before asynchronous work begins; cancellation terminates active validation. This preserves full first-validation authority while avoiding redundant work on unchanged inputs. [Architecture](architecture.md) explains cache identity and cancellation; [dated evidence](../reports/editorial-completion-2026-09-11.md) records observed performance.

## 2026-09-11 | Integrated | Reproducible evaluation records its exact subject

The request for stable evaluation required results traceable to an identifiable code and data state. The method captures source fingerprints, toolchain and browser versions, exclusions and timings, and treats interrupted runs or changing inputs as failures. Independent expected XML and external schema checks complement browser and storage behavior. Cold Firefox schema work justified adjusting affected test waits to measured work while preserving assertions; retries cannot conceal an initial failure. [Testing](testing.md) owns the method and the [completion report](../reports/editorial-completion-2026-09-11.md) states its acceptance boundary.

## 2026-09-11 | Integrated | Wenzelsbibel specialization follows an explicit editorial model

The user requested branch consolidation and a Wenzelsbibel annotation workflow, authorizing the modeling of missing register, verse and image contracts. The Notes pilot was integrated into main and the workspace was built on the shared XML session. Collective-agent records and independent verse mappings express the selected model; the authored image profile separates permissive editing from completeness review. Missing source rules, including the original image schema, remain identified as missing. [Wenzelsbibel](wenzelsbibel.md) owns the model and source basis; the [workflow report](../reports/wenzelsbibel-workflow-2026-09-11.md) records the initial evaluation.

## 2026-09-11 | Corrected | Examples establish what they loaded

A production check found a missing codex asset returning HTML with successful HTTP status and replacing the XML session. Example admission now checks the content boundary, and the synthetic fallback declares its own workspace without inheriting the codex image resolver. The same review found that copying local research data into build output could cross the redistribution boundary. Public artifacts therefore require explicit versioned resource selection. [Data](data.md) and [testing](testing.md) own the resource and missing-asset contracts.

## 2026-09-11 | Corrected | A visible unfinished edit has one owner

The synthetic example exposed competing input owners when a project panel appeared beside XML or metadata editing. The shared ownership contract was extended so those source views retain the staged edit and project forms resume in the appropriate reading context. This continues the September input refactor, which unified unfinished reading, XML and metadata changes. A contextual surface must never clear another visible draft merely because it rerenders. [Architecture](architecture.md) and [design](design.md) define ownership and restoration.

## 2026-09-05 | Integrated | Editorial integrity includes unfinished work

Assessment of the letter, charter, lexicon and reading workflows showed that exact XML splices alone did not make everyday editing safe. Literal input, collision-aware output and independent recovery became integrity requirements. Read-only mode was placed at the mutation boundary; deterministic starters retained distinct dictionary and article forms while existing documents determined their own capabilities. The decision protects source and unfinished intervention without forcing documents into a convenient template. [Specification](specification.md) owns the requirements; the [assessment](../reports/project-assessment-2026-09-05.md) records their trigger.

## 2026-09-05 | Corrected | Acceptance preserves origin and review preserves history

The assessment exposed confirmation erasing machine origin and reviewed pages appearing current after editing. Acceptance therefore retains provenance and records human acceptance separately; review binds to the actual source scope while keeping earlier history. This corrects the June convention of removing the AI responsibility marker on confirmation. Annotation coverage, model origin and current review require independent evidence. [Data](data.md) defines their representations and [specification](specification.md) defines the transitions.

## 2026-09-05 | Corrected | Maintained knowledge and dated evidence have distinct owners

The June consolidation removed duplicated planning and status material after copies diverged; the July refactor continued that separation into function-specific knowledge and dated reports. The September refresh retained upstream notices and the independent converter contract, and made implementation, release scope and historical observations separately navigable. Copied version fields also caused unrelated maintenance, so the shared documentation schema version gained one owner in the [index](INDEX.md). Git and substantive update dates identify content history; [reports](../reports/README.md) preserve run-specific evidence.

## 2026-08-24 | Integrated | Source interpretation composes local evidence

UFBAS and heterogeneous TEI exposed global folio, word or line modes hiding legitimate structures and mixed editing units. Source Profiles therefore compose namespace-aware document evidence with conservative schema evidence and project policy. Navigation retains supported source-backed channels; granularity belongs to the local cell. This corrected the earlier global word-token rule and local-name-only interpretation. Foreign elements with TEI-like names remain distinct. [Architecture](architecture.md) owns the interpretation model and [data](data.md) the supported encodings.

## 2026-08-24 | Integrated | Schema evidence and output authorization have different authority

Authoring needed live schema information without incomplete vocabulary analysis blocking reading. Effective schemas therefore contribute conservative hints; unresolved evidence remains unknown. Output separately requires every schema in the effective ordered set to validate the exact projected bytes, with TEI All supplying the default only when a project provides no schema. Asynchronous evidence that leaves navigation unchanged must preserve active selection. [Specification](specification.md) states this authority boundary and [architecture](architecture.md) explains its composition.

## 2026-08-24 | Integrated | Document sessions bound asynchronous work

Whole-book work exposed model results outliving their revision, context changes before successful loading, and implicit encoding or external-write assumptions. Documents gained session identity, revision, undo history and savepoints, with asynchronous jobs tied to their subject. Load, proposals and output recheck that subject before changing state. Unsupported encodings are refused because fidelity depends on a defined byte boundary. Later persistence refactoring applied the same rule to delayed writes and detached editing surfaces. [Architecture](architecture.md) and [specification](specification.md) own these contracts.

## 2026-08-24 | Integrated | Progressive access preserves arbitrary source

The UFBAS book made whole-document source rendering impractical and exposed a preserved header without an editing surface. The selected navigation unit became the source-editing scope while the complete document remained the validation and commit boundary. Metadata combined safe common fields with exact header access; mixed content retained its XML path. Progress and later note filtering reused source projections, and expensive folder work remained explicit. This makes frequent work direct while preserving arbitrary TEI access. [Design](design.md) owns the disclosure pattern.

## 2026-08-24 | Corrected | Browser evidence must survive a clean checkout

Early browser use exposed selection, visibility and stale-surface defects beyond engine fidelity checks. Acceptance therefore combined deterministic proofs, independent XML checks and browser interaction with accessibility inspection. A clean Linux checkout then revealed missing synthetic resources, platform-specific harness assumptions and controls overlapping under different font metrics. Tracked inputs and rendered geometry became verification subjects. Real editions remain necessary because they expose combinations absent from small fixtures. [Testing](testing.md) owns the method and [design](design.md) responsive behavior.

## 2026-08-22 | Corrected | Generated TEI must pass structural admission

The Hersch pilot produced local-model proposals that were placeable but editorially unreliable, and generation responses omitting essential TEI structure. Generation received a minimum complete skeleton and admission checks that refuse malformed, unsafe or incomplete responses before session replacement. Review was also completed for stand-off notes, with cleanup of unused session-created responsibility metadata after rejection. These decisions preserve the deterministic document when model output is poor. [Integration](integration.md) and [specification](specification.md) own generation and proposal admission.

## 2026-08-22 | Corrected | Local model identifiers follow the local runtime

The pilot found an installed Ollama model that repository aliases could not select. Exact nonempty local identifiers were therefore accepted from the user while cloud providers retained catalog validation. The local runtime is authoritative for installed names. This sits within the later provider-adapter boundary, through which trusted application code supports protocols and project manifests remain declarative. [Integration](integration.md) owns provider configuration and the boundary for data sent to services.

## 2026-08-22 | Integrated | Hersch interchange preserves the project format

The June inline-GND work separated register-based editing from Hersch delivery. Corpus and schema evidence selected typed inline elements and authority syntax, including the format's loss of place annotations. Export began as an opt-in handover; re-import wiring waited for an ordinary Save decision. The real pilot resolved this by lifting the recognized Hersch format for editing and projecting it back on output. Repeated import/export must reach an exact fixed point. External image folders provide session-local access without copying on Save. [Integration](integration.md) owns the exchange contract.

## 2026-07-27 | Corrected | Comparative claims require evidence of the difference

LEAF-Writer's workshop record contradicted the earlier broad claim that no tool combined TEI annotation, assistance and human review. Comparison was narrowed to source fidelity, schema admission and browser persistence, with architectural inferences distinguished from measurements of a running instance. The correction keeps the research claim proportionate to its evidence. [Project](project.md) owns the related-work comparison.

## 2026-06-20 | Integrated | Proposal review follows the construct being judged

Per-entity confirmation left proposed markup, critical marks and notes without a consistent human decision path. Review was generalized to AI-marked constructs at their contextual surfaces, protecting human markup by default. Rejection follows the construct's meaning, preserving wrapped text while removing a proposed note or gap marker. A gap cannot itself recover replaced text; an introduced note-target identifier can remain. The original confirmation rule was later corrected to preserve provenance. [Specification](specification.md) and [design](design.md) own current review behavior.

## 2026-06-16 | Integrated | Assistance is additive and project-aware

After temporarily hiding the unproven generation entry, the user explicitly restored it and requested general assistance. One user-controlled gate was chosen so the deterministic editor remains complete with AI disabled. Instructions bind to project document types and proposals reuse source-preserving mutations with persistent TEI responsibility. Confidence remains categorical and origin has color and non-color cues. Deterministic pipeline checks and model-quality assessment provide distinct evidence, with scholarly acceptance retained by the editor. [Integration](integration.md), [data](data.md) and [testing](testing.md) own these contracts.

## 2026-06-13 | Corrected | Editing and annotation use distinct gestures

A real letter exposed the conflict between single-click editing and selecting fixed text for annotation. The line-editor experiment was withdrawn in favor of double-click editing and selection-based annotation, with wrapping fields for long prose. Selection must remain visible when an annotation form gains focus. Overlaps require a complete layer inspector because an innermost-only projection hides structure. These decisions align an action with the source object it can safely change. [Design](design.md) owns gestures and feedback.

## 2026-06-13 | Integrated | The index supports reconciliation in context

Dense forms obscured the index's overview function and authority identifiers were difficult to verify. The index became a filterable reconciliation surface with direct record links, while detailed editing stays at the mention or selected record. Unknown index types remain visible with an explicit editing boundary. Repeatable typed authority identifiers belong to entities; mention pointers retain entity identity, including after retyping. Automatic lookup requires project opt-in because it sends edition text outside the browser. [Data](data.md) and [design](design.md) own this contract.

## 2026-06-12 | Integrated | Plaintext intake transports encoded structure

A real-letter workflow established deterministic text and image intake as an editor entry point. Explicit page markers determine breaks; images follow that order and cannot infer text boundaries. Semantic annotation remains an editorial action, preventing a pseudo-syntax from becoming an unreviewed alternative to XML. Deterministic drafts receive neutral source status. A draft lost on refresh also established recoverable unfinished work and explicit discard. [Data](data.md) specifies intake conventions and [worked examples](worked-examples.md) their editorial use.

## 2026-06-12 | Integrated | Guided markup uses bounded vocabulary evidence

The request for TEI Guidelines support, followed by difficulty reaching a date's attributes, established contextual vocabulary and attribute editing. Versioned Guidelines data supplies reference evidence and project elements supply a curated working set; broad module inventories are unsuitable as unfiltered action menus. Missing reference data degrades to explicit configuration, while local date hints remain advisory because uncertainty may be intentional. Formal output validation retains separate authority. [Design](design.md) and [architecture](architecture.md) own guidance and vocabulary resolution.

## 2026-06-12 | Corrected | Visual semantics are shared and inspectable

UI reviews found inconsistent colors, hidden controls still rendering and provenance depending on undefined styles. Shared tokens established consistent meanings for interaction, actions and AI origin, with non-color evidence for provenance. The TEI palette required accessible text variants alongside bright fill colors; semantic visibility was enforced centrally against conflicting component styling. These decisions extend the expert-in-the-loop and categorical-confidence principles adopted from related tools. [Design](design.md) is the maintained value source.

## 2026-06-11 | Integrated | Dual reading edits remain atomic

The Wenzelsbibel encodes diplomatic text alongside original and normalized attributes. Related word changes therefore commit atomically, preserving the distinction between absent normalization and an empty value, and mirroring diplomatic text only where the source encodes that relationship. Normalized reading remains a projection. Offset-dependent annotation stays with the diplomatic view; element-anchored editing can operate in either view. [Wenzelsbibel](wenzelsbibel.md) owns the encoding and [specification](specification.md) atomic editing.

## 2026-06-10 | Integrated | Projects declare policy for several document types

The user corrected the assumption that a project was an edition type. A project can contain different document types, so a declarative manifest binds policy per file and type, with defaults and source detection as fallbacks. Open project folder uses an explicitly granted directory handle rather than origin-private storage because editors need ordinary files in existing workflows. Missing editorial rules remain unspecified instead of being inferred. [Data](data.md) defines the manifest and [integration](integration.md) project authority.

## 2026-06-10 | Integrated | Reading and source share a contextual workspace

The user rejected source mode displacing the facsimile and intermediate screens interrupting direct editing. Reading or XML became the left work surface with project-dependent context alongside it. A separate welcome surface was withdrawn; the empty editor retains direct loading. Short texts can remain continuous, generated navigation aids stay distinct from source labels, and controls remain near their subject. Complete control groups wrap under constrained width. [Design](design.md) owns the layout and disclosure pattern.

## 2026-06-10 | Rejected | Automatic reformatting and prerequisite configuration

Source-editor refinement raised two possible conveniences. Pretty-printing was refused because it rewrites unrelated lexical choices; mandatory configuration before file opening was rejected because source-derived entry is a product requirement. Exact XML remains a first-class path with explicit checks, and guided forms appear when their evidence exists. [Specification](specification.md) owns preservation and open-document requirements.

## 2026-06-10 | Rejected | Consolidating landing and editor

The landing appeared redundant after direct editor entry and a separate About description. The user approved consolidation, then reversed the decision after seeing it. The public landing was retained because its presentation served a real purpose; shared example configuration limited the cost of overlapping entry points. This explains the separate public and working surfaces in [design](design.md).

## 2026-06-10 | Corrected | Public descriptions explain observable behavior

The user rejected promotional shorthand and challenged both unexplained byte identity and the term emergent granularity. Public text therefore explains the editorial consequence of preservation and states that the editing unit is read from the document. It identifies browser and data-transfer boundaries where relevant and avoids treating temporary feature flags as product identity. Examples are framed as projects because their sources and purposes differ. [Project](project.md) and the [user overview](../README.md) own that description.

## 2026-06-10 | Integrated | Shared mutations preserve source meaning

Review found duplicated mutations and XML-like regular expressions disagreeing with the reader about nested mentions, notes and no-op changes. Mutations were consolidated behind a shared source-based boundary using parsed structure and freshly resolved targets. Structural operations follow the source's milestone form and refuse ambiguous partial changes. Inspection and editing must refer to the same construct; unchanged input preserves source and history. [Architecture](architecture.md) owns the boundary and [testing](testing.md) its acceptance conditions.

## 2026-06-10 | Integrated | Facsimile interpretation is project evidence

The codex exposed polygon-only zones and bare filenames requiring an IIIF resolver. Geometry and resource resolution became projections of encoded or declared project evidence. Image intake later showed that a generic resolver must preserve the opportunity for a project resolver to interpret a filename. Coordinate-scale and manifest support require explicit parsing contracts; recognizing a format does not establish its implementation. [Integration](integration.md) and [data](data.md) own the supported image contracts.

## 2026-06-09 | Integrated | Real-source evidence respects redistribution rights

Preparing Hersch examples exposed the assumption that publicly accessible data could be redistributed. Rights-bound material remained local and reproducibly materialized; committed examples use rights-cleared sources or explicit synthetic twins. DEPCHA later followed the same rule. Local availability and a fallback must be reported separately, and example visibility cannot establish a licence. The September build restriction applies this decision to production artifacts. [Data](data.md) owns provenance and [worked examples](worked-examples.md) the evidence each source supports.

## 2026-06-09 | Corrected | Working code does not establish scholarly acceptance

The user challenged a claim of experiment success before research partners had accepted its value. The criterion became demonstrably improved TEI with deliberate curation distinguishable from preserved pipeline output, followed by responsible editorial assessment. Both demonstration objects were exercised through teiCrafter, replacing the earlier Hersch demonstration through EditionCrafter. Synthetic reconstruction, real-source behavior and user judgment remain distinct evidence. [Project](project.md), [worked examples](worked-examples.md) and [testing](testing.md) own those claim boundaries.

## 2026-06-08 | Integrated | Critical markup follows TEI semantics

Textual criticism required decisions beyond ordinary wrapping. A gap replaces text because the TEI construct is contentless, and the reading view must expose the marker and its editing boundary. Removal of a wrapper shared by sibling content is refused so a cell action cannot silently remove another passage's annotation. Whitespace preservation belongs in the common edit contract. [Specification](specification.md) owns these requirements and [design](design.md) their visible consequences.

## 2026-06-08 | Integrated | Conversion and assistance have separate authority

SZD supplies Page-JSON and catalog metadata rather than ready transcription TEI. Its conversion contract was grounded in the source prototype and kept deterministic; model assistance is reserved for proposals an editor can judge. A coordinate-unit doubt was resolved against the correct field, and duplicated fixture text was routed to its converter rather than hidden in the editor. The related repositories remain independent with explicit data-flow contracts. [Converter reference](converter-reference.md) preserves the frozen mapping and [integration](integration.md) the project boundary.

## 2026-06-04 | Corrected | Editing fidelity needs more than an identity round trip

Audit and browser use found entity-escaping, whitespace and newline defects beyond unchanged-file comparisons. Verification expanded to deliberate edits with independent complete expected output, including entity notation and preserved edge text. Integrity checks use encoded identifiers, and tolerant lossless parsing remains distinct from structurally valid projection. Assertions about styling or safety also require checking the artifact rather than repeating intended behavior. [Testing](testing.md) owns the fidelity method.

## 2026-05-30 | Corrected | The editor became the canonical working path

Hersch and SZD showed that a word-only editor and generation stepper could not represent the intended workflow. The chosen core retains raw XML and performs deliberate offset splices, letting file diffs expose intervention without unrelated serializer normalization. Generation became an optional marked draft entering the same editor, and the stepper was retired. Interpretation later gained namespace and local-granularity contracts. [Architecture](architecture.md) owns the model and [project](project.md) its editorial purpose.

## 2026-02-05 | Integrated | Prototype exploration and method

The [FORGE 2023 prototype](https://doi.org/10.5281/zenodo.8425163) explored LLM conversion of correspondence into TEI. The renewed project began with an import-to-export stepper and adopted a walking-skeleton-first approach so real sources could expose constraints. Function-separated knowledge and expert-in-the-loop principles later supported the editor-first correction. The early market analysis was narrowed when related work contradicted its broad novelty claim. [Project](project.md) owns the lineage and methodological framing.
