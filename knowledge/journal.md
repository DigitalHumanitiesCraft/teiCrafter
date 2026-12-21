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
updated: 2026-12-21
language: en
topics: ["[[Decision Log]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, derivation, plan]
---

# teiCrafter Decision Journal

The entries record the triggers, decisions and reasons that explain teiCrafter's development, in reverse chronological order. Integrated, Corrected and Rejected identify substantive transitions, Built identifies abilities added to the core, Decided identifies a direction set without a received delta, and Compacted identifies maintenance of their provenance.

## Open

Nothing open.

## Entries

Entries older than the five newest substantive entries are condensed below into phase summaries. Full texts of entries up to 2026-12-15 stand in the [journal archive](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/73332944b5f3c9667bf0bb8184d2cc16572ac273/knowledge/journal-archive.md) at commit `7333294`.

### 2026-12-21 | Built | Saved files in the SZD comparison

The [Chromium comparison](testing.md#predecessor-comparison) found the change in the wording of the pseudonymous role introduced by `a15088f` and adopted in SZD by `992f9d2`. With that exact translation accounted for, the saved files agreed after each scripted edit for LF and CRLF. The comparison uses a simulated file handle on a derived test document.

### 2026-12-21 | Corrected | Repeated core updates

An edition may already hold the requested core. Repeating an update used to rewrite every file in that case. The updater now checks the actual contents and the manifest before skipping the copy. A matching version number alone cannot establish equality because several development states may share it.

The first [predecessor comparison](testing.md#predecessor-comparison) matched the selected XML operations against the pinned SZD revision with both line endings. The full comparison of editor actions and saved files remains open.

### 2026-12-18 | Built | Large-document incremental architecture, parse flags and text-view parity for 0.5.0-dev

Working on multi-megabyte word-level TEI editions exposed whole-document string copies and rescans on every keystroke, scroll and caret move, parser depth and `xml:id` limits in libxml2, hardcoded `body` and `pb` lookups, and word-model, text-view and accessibility gaps.

To preserve a single shared editor state and undo history without splitting large documents, `0.5.0-dev` on `main` moved hot paths to edit-bounded or windowed work. The text view updates incrementally from scan checkpoints with per-layout caching and overlapped pre-scanning, check workers maintain a persistent document copy updated by incremental deltas while running conflict, single-pass reference (`readPointers`) and acceptance-scope checks off the main thread, page breaks track incrementally for logarithmic lookups using configured root and page-break elements, XML attribute folding, stand-off apparatus caches and TEI facsimile dirty tracking probe bounded local windows with fallbacks for multi-kilobyte tags (sharing `openTagAt` and `startsTagName` in `lib/xmlscan.js`), word-model and toolbar field helpers read bounded local windows, and dirty, acceptance and check-currency comparisons share a WeakMap-memoized `sameDoc` wrapper over CodeMirror `Text.eq()`. Well-formedness, RELAX NG validation and Schematron evaluation share libxml2 parse flags (`XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS`) that lift depth and size limits, keep line numbers past 65,535, and defer duplicate `xml:id` findings to schema validation. Word-model and text-view parity added unit-by-unit deletion preserving intervening comments, line breaks and trailing spaces before comments, nested word elements and indented `<choice>`/`<supplied>` whitespace inside words, punctuation protection against typing, pair-form empty `<lb></lb>` line-end handling, backward pointer drag snapping, word-model handling for `Mod-Backspace`, `Mod-Delete`, `Tab` and `Shift-Tab`, caret resting before the first word on leading dividers or `Ctrl+Home`, `Replace All` skipping hidden markup inside the shown root, a keyboard-focusable inactive word field with tooltip and two-step `Escape`, 24 by 24 CSS pixel line and divider targets with 4.5:1 muted contrast, plain-language refusal messages and throttled standing refusals that survive clean background checks.

Evidence: unit, edition, fidelity and Chromium browser suites on `main`, three independent read-only diff reviews with every blocker and warning resolved and regression-tested, and full latency-gate and acceptance verification on multi-megabyte companion word-level editions.

### 2026-12-18 | Built | 0.5.0-dev core extensions for words, registers, folds, goto and front/back

Moving an edition onto the core exposed gaps in word-level editing, register maintenance, attribute folding, passage navigation and structural text sections, which were resolved as general core extensions.

Core version `0.5.0-dev` was opened on branch `feat/core-0.5-extensions` with declarative slot extensions for bare in-word line breaks (`words.breakInside: true`), attributes reset on split and combined on join (`words.splitReset`), a single-attribute toolbar word editor (`words.field`), optional case-insensitive register kind matching (`kinds.caseInsensitive`) and source-line fallback for unidentified passages (`goTo.includeUnidentified`). In addition, local writable JSON registers now support inline entry renaming while preserving all other bytes, XML attribute folding unfolds covering stand-off apparatus anchors around the caret (closing that TC-EDT-18 deviation), and `textView.root: "text"` renders and edits `front`, `body` and `back` as structural sections while keeping `"body"` as the default root (TC-EDT-10). Keeping each addition declarative and opt-in preserves backwards compatibility for existing editions and keeps project conventions out of the core.

Evidence: unit tests added and extended on branch `feat/core-0.5-extensions` covering word editing, toolbar word attributes, register renaming and case-insensitive kinds, apparatus anchor unfolding, unidentified passage navigation, companions and `front`/`body`/`back` sections.

### 2026-12-17 | Built | UI polish, Promptotyping framing and review hardening for 0.4.1-dev

A live browser review of the public start page and the SZD demo surfaced four UI friction points (blank dark screen on boot, silent cancel on the AI proposals picker, tooltip overlap over the document title button, and a stale `?doc=` parameter after opening local files or creating new documents) plus minor label punctuation drift.

Core version `0.4.1-dev` was opened on branch `fix/ui-and-save-polish` with an accessible initial loading state, explicit picker cancellation feedback and ellipsis on the proposals button, header-aware tooltip positioning, guarded URL cleanup, and consistent DE/EN label punctuation. The README, guide and start page now explicitly frame teiCrafter as an unchanged core paired with a Promptotyping knowledge skeleton and declarative edition contract, with the starter prompt enforcing the core boundary.

Evidence: `npm run check` (unit, browser and fidelity suites), `npm run edition`, regression tests for labels, prompt sync and UI polish, and an independent read-only diff review whose two guard fixes were applied before finalizing the branch.

### 2026-12-17 | Compacted | Knowledge base distilled and remodelled

The knowledge base had accumulated duplicated slot descriptions across four files, code-level detail in architecture and specification, superseded milestone prose, resolved operator quotes and uncondensed journal entries beyond the five-entry rule.

Every requirement in the specification now carries a descriptive heading and compact normative clauses with `docs/core/edition.schema.json` as the single source of truth for slots, and genuine deviations are separated from accepted design limits. Architecture, data, design, testing, derivation, project and plan now hold current state only, the work-package procedure moved from the plan into `AGENTS.md`, `## Open` was cleared after moving the TEI register direction question into `plan.md`, and older journal entries were condensed into milestone summaries plus one archival pointer to commit `7333294`.

Evidence: automated link, anchor and style checks, `npm run unit`, and an independent read-only diff review confirming no lost requirements or decisions.

### 2026-12-17 | Decided | Versions, taking part and the repository root

The operator asked that the public version match GitHub and that versions be planned through issues and milestones. The [rules](../AGENTS.md#versions-issues-and-commits) now assign one number to one core state, require a tag and release per released version, and bind planned changes to milestone issues, replacing the earlier rule of 2026-12-16 that no feature is assigned to a version below 1.0. Version 0.4.0 gathers the ten packages built for the Wenzelsbibel.

The README now states how to take part, names agentic engineering as the development method and cites the software itself. Unused root files (the code of conduct, `codemeta.json` and `.vscode/` server recommendation) were removed, `ruff.toml` moved beside the Python tooling, and two timing-sensitive browser checks were stabilised.

Evidence: automated version consistency check and browser runs on main.

### 2026-12-17 | Built | Word model, stand-off apparatus and register for the Wenzelsbibel

The final three packages for the Wenzelsbibel landed on main, each after independent review rounds.

- Word model (TC-EDT-18) edits running words in the text view with whole-word selection, guarded joins and splits, reserved identifier checking from a JSON file, line selection and attribute folding in the XML view that refuses unseen removal of folded attributes as the simpler safe option.
- Stand-off apparatus (TC-EDT-19) lists nested and crossing entries covering a place, reports broken pointers and unlisted types without silent repair, and creates, edits by difference and deletes entries in one undo step across document and companion, verified on both `listApp/app` and `noteGrp`.
- Register (TC-REG-03, TC-REG-04) shows references and missing identifiers in the right column and creates new entries in a JSON register file saved through the shared save path outside document undo.

Whether new anchors stand inside or outside word elements stays an edition choice. Pre-marked comment places and authority lookup from the new-entry form remain unbuilt deviations, and whether the core also writes TEI registers stands in [plan](plan.md#decisions-needed-later).

Evidence: unit suite on main, single-file browser runs for all three packages and an independent byte comparison of new apparatus entries against the earlier Wenzelsbibel editor.

### 2026-12-17 | Built | Companion documents, line zones, working state per division and passage corrections

Four mid-series packages for the Wenzelsbibel landed on main after independent reviews.

- Companion documents (TC-EDT-15, TC-SAV-08) open `xi:include` companions in one editor state and save companions first and the main document last. Storing an interrupted-save marker in browser storage or in the files was rejected because storage can be lost and extra file markers write unrequested data. Interrupted saves are instead detected at next opening via dangling companion pointers, with pointerless edits accepted by the operator as a known limit.
- Line zones (TC-FAC-04) draw surface zones over the active page image, highlight zones of selected lines and navigate from clicked zones to lines, skipping zones when aspect ratios mismatch.
- Passages (TC-EDT-03) resolved the root via `shownPart` and enforced schema checks on every passage holding markup beyond line breaks, so `passages` only restricts.
- Working state per division (TC-SAV-09), citation navigation (`goTo`, TC-EDT-16) and opened folders (TC-EDT-17) landed with options reproducing earlier Wenzelsbibel acceptance records byte for byte. Multi-step working states beyond `draft` and `approved` were not built.

Evidence: unit suite, single-file browser runs, fidelity check for save-path changes and a comparison script against the earlier Wenzelsbibel editor on synthetic book files.

### 2026-12-17 | Built | Four abilities of the core for the Wenzelsbibel

The first four Wenzelsbibel packages landed side by side, each with failing-first tests and independent review.

- Passages of complete elements (TC-EDT-03) let actions wrap across word elements while `passages` keeps the SZD rule and `xmlView.completeEndTags` lets editions turn off end-tag completion.
- Manuscript layout (TC-EDT-14) added column-break dividers, restarting margin line numbers, header labels and template place labels as non-text point widgets.
- External pointers and image service (TC-VAL-07, TC-FAC-03) allowed edition-declared cross-document pointers to stay unchecked until companions supply identifiers and mapped graphic paths to IIIF Image API services following `pb/@facs`.
- Project rules (TC-VAL-02, TC-VAL-03) added an allow-listed Schematron evaluator using libxml2 XPath in a worker, refusing unsupported constructs by name because Chrome removed native XSLT.

Evidence: unit and browser suites for each package, with review defects fixed before merge.

### 2026-12-17 | Decided | The Wenzelsbibel becomes an edition of the core

The operator decided that `wenzelsbibel-teiCrafter` is derived from this core without carrying traces of the SZD editor it was copied from. A gap analysis showed that the core covered opening, byte-exact saving, validation and acceptance but lacked the edition's core workflows. The earlier version 1.0 exclusions for companion files and a word model were lifted so those abilities enter as general slots with a second user where applicable (such as the ParlaMint trial for the word model). The Wenzelsbibel moves once unedited and edited book saves match its earlier editor byte for byte.

### 2026-12-17 | Compacted | Version 0.3.0, frozen document curation and start page revision

The operator rejected account-book-specific additions (a header panel and multi-row marks) and ruled that trial editions yield only general core abilities. Version 0.3.0 generalised this into editing attributes of enclosing elements from the caret (`wraps: false`, TC-EDT-13) and fixed two deviations harvested from the frozen documents (unprotected pointers and HTML files opened as documents). The operator also confirmed that no editors are available for a user trial, which is now stated in [project](project.md#work-of-editors).

Two readers curated the frozen documents against the live code and preserved their still-valid lessons (Blob recovery limits, Schematron constraints, Firefox timings, single-state scaling, single schema file and the no-middle-dot rule) before removing the obsolete `frozen/` tree, journal archive and older reports with the operator's consent, and they remain readable at commit `7333294`. Following operator feedback, the start page and README were rewritten to separate core guarantees from edition choices, explain coding agents plainly and align the demo screenshot with the linked demo.

### 2026-12-16 to 2026-12-17 | Compacted | Version 0.2.0 built, independent checks and guide trials

Version 0.2.0 separated the core under `docs/core/` from the SZD test edition under `test/editions/szd/`, added the slot schema, version file and hash list, generalised the action registry to any TEI element with value kinds read from RELAX NG, shipped English and German labels, added the poem example edition, `guide.md` and the edition tools, and rebuilt the text view on two uniform rules (judged by drawn state, one caret position per drawn spot) after five review rounds caught recurring edge cases. Page images from TEI facsimiles and local folders (TC-FAC-02) and table cells (TC-EDT-05) entered as general abilities, alongside operator-requested additions (further elements, letter parts, `(i)` explanations, shortcut overview, new-document starter and optional XML end-tag completion).

Independent checks at `6691361`, the operator's Wheaton day book trial and two blind agent set-ups from the guide (Jane Addams Financial Documents and ParlaMint) surfaced core and guide defects that were corrected with regression tests (`a15088f` and follow-up commits), leaving unchosen core improvements deferred in the [plan](plan.md#deferred-core-needs-from-guide-trials).

### 2026-12-16 | Compacted | Core breadth, conceptual model and proofs of version 1.0

The operator widened the core's [breadth](project.md#breadth) to any material TEI can encode, ruled that the [public page](project.md#public-page) presents the core and links to real editions on their own sites, and replaced the seven completion criteria with the three [proofs of version 1.0](project.md#completion-of-version-10) plus mandatory save fidelity.

An inventory against letters, account books and corpora established the [conceptual model](architecture.md#conceptual-model) and [report](../reports/core-model-inventory-2026-12-16.md), settling the core's reversible technical baseline (wrapping complete elements, table cell roles, header-list registers, local folder images, RELAX NG in 1.0, Enter indentation as a named TC-FID-04 exception, `teicrafter-proposals/0.2` and schema-derived attribute editors) and reorganising the top-level `knowledge/` folder around the core alone.

### 2026-02-05 to 2026-12-15 | Compacted | Earlier core milestone 1 and pre-core history

On 2026-12-14 the operator changed direction from the frozen application under `docs/` and the paused library under `src/` to a single static editor core derived from the SZD editor at commit `2db102b` ([decision record](variant-common-core.md)). On 2026-12-15 Milestone 1 hardened that core across rounds examined by fresh readers, introducing the shared XML scanner, the read-back save path, worker-isolated validation and the independent Python fidelity harness.

The full history of Milestone 1, the direction change and the earlier phases from 2026-02-05 to 2026-12-14 (the FORGE prototype, the project-based application, the source-first rebuild and the workshop audit) stands in the [journal archive](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/73332944b5f3c9667bf0bb8184d2cc16572ac273/knowledge/journal-archive.md) at commit `7333294` and the [frozen documents](INDEX.md#frozen-application-and-paused-library).
