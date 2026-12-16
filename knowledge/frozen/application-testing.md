---
title: teiCrafter Testing and Evaluation Harness
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Testing
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/testing
status: archived
created: 2026-05-30
updated: 2026-12-16
language: en
topics: ["[[Software Testing]]", "[[Evaluation]]", "[[TEI XML]]"]
related: [architecture, specification, data]
---

# teiCrafter Testing and Evaluation Harness

This document describes the evidence for the frozen application under `docs/` and the tests of the paused library under `src/`. The checks of the editor core under `core/` stand in its [testing](../testing.md).

## Evidence and acceptance

Technical claims require evidence at the layer where the behaviour occurs. Pure model proofs establish source transformations; schema execution establishes formal validity; browser scenarios establish interaction and delivery. Scholarly correctness and user acceptance require editorial judgment beyond those checks.

[The completion report](../../reports/editorial-completion-2026-09-11.md) records the executed product evaluation, source availability, toolchain, results and remaining acceptance scope. [Reports](../../reports/README.md) own run counts and timings. This document defines the repeatable method and the limits of each evidence class.

| Evidence | What it establishes | Limit |
| --- | --- | --- |
| Node contract proofs | Exact parsing, projection, mutation, state ownership and refusal behaviour against controlled inputs | Browser execution and scholarly interpretation need separate evidence |
| Independent Python/lxml harness | Reference/candidate text fidelity, structural invariants and formal schema evidence | Its comparative schema mode does not authorize browser output |
| Static checks and production build | Curated type coverage, coding checks and required deployment assets | A build alone does not establish a working interaction |
| Chromium and Firefox scenarios | Rendered workflows, downloads, recovery, asynchronous guards and capability fallbacks | Claims apply to exercised states and supplied fixtures |
| Axe checks | The configured automated accessibility floor in inspected views | Manual keyboard, assistive-technology and WCAG review remain necessary |
| Expert review | Correct editorial mappings, annotations and interpretation for a source project | Must identify the reviewed material and scope |

## Fidelity and adversarial checks

The [reference index test](../../test/proofs/reference_integrity_check.mjs) covers `element(id)`. The [structural proof](../../test/proofs/structural_check.mjs) also covers `element(id/1)` and its percent-encoded form. The guard protects that ID without evaluating the path. It does not evaluate arbitrary XPointer expressions. The [collection reader](application-architecture.md#output-and-file-operations) checks named targets and refuses unsupported expressions into known members.

For [VC-AUTHOR-2](../../test/acceptance/BROWSER-CHECKS.md#vc-author-2-merge-with-previous), run `node test/proofs/structural_check.mjs` and `npx playwright test register-integrity --grep "paragraph merges|merge across a referenced anchor"`. The structural proof compares the ordered original page references with the reopened result. The browser test joins paragraphs first on one page, then across a page break in the public letter. It compares the downloaded XML with the source minus the intended wrapper boundaries, then checks the next download byte for byte. The anchor case checks refusal before an undo step. Comparing only the two exports would miss damage introduced before the first export.

For the [sample project](../../docs/data/editor/hsa-7711/README.md), run `npx playwright test register-integrity --project=chromium --grep "configured letter folder"`. Only the picker is replaced. The test writes the project files to origin-private storage, checks the manifest type for both filenames, saves the annotated letter, verifies the unchanged transcription and reopens the XML through its new Project entry. It compares the following download with the bytes read from storage. This does not exercise the operating system permission dialog, a browser restart or a second person's installation. Firefox uses the separate single-file workflow.

Run `node test/proofs/project_output_controller_check.mjs` and `npx playwright test register-integrity --grep "linked paragraph|broken companion"`. The controller test checks explicit self-links and the order of inspection and download. The browser cases use a public dateline with test links. A pointer in `index.xml` protects paragraph `b` in `letter.xml` before and after ZIP reopening. A missing target must block Save, Download and Project package without a download event.

The [letter and page index procedure](../../test/README.md#letter-and-page-index) checks a continuous export, failure, repair and reopen sequence. Its source is the [public TEI letter](../../docs/data/editor/szd/o_szd.1079.tei.xml). The companion is generated from its surfaces and graphic URLs. This is a package assembled for testing, not an independently edited multi-file edition. Playwright builds and opens the collection. This automated path does not supply a ready-made package for manual acceptance or a retained per-browser run report. The scenario blocks off-site requests. It compares both decoded XML strings with the expected source after each successful export and counts download events during failure and repair. It does not compare the complete ZIP bytes or test a native file write. Preserved URLs do not establish remote availability, image alignment or rights to redistribute scans.

The standalone orphan case changes a local pointer in the linked dateline. The missing target must remain visible after schema validation and the download must retain the input bytes. The browser test repeats the same Download after a failed package request. Both XML downloads must succeed, with no ZIP event between them. It does not repair the source or record a review.

To check the [collection transition](application-architecture.md#output-and-file-operations), change only `pb/@facs="#surf_2"` to `#lost` in a temporary copy of the public letter. Open the copy as a standalone XML file and request Download, Project package and Download again without editing. Count download events separately from status messages. The [previous failure](../journal-archive.md#2026-12-12--corrected--output-evidence) produced only the first download.

The [output controller test](../../test/proofs/project_output_controller_check.mjs) compares the public letter with a companion pointing to an exact path, a spelling variant and an absent path. A differently cased fragment ID is a missing target, not a filename mismatch. The [browser case](../../test/e2e/register-integrity.spec.js) checks that a mismatched path prevents the destructive merge and all validated output requests while Working copy retains both original XML strings. The [structural proof](../../test/proofs/structural_check.mjs) checks conflicting names, a path in a different directory and a remote URL.

The [nested folder scenario](../../test/e2e/safety.spec.js) simulates a filename collision with browser file handles backed by memory. A qualified self-link must stop Save without creating a file or requesting a download. Undo restores the original draft and permits a numbered filename. The [pointer proof](../../test/proofs/project_output_controller_check.mjs) contrasts relative bases, linked IDs and unsupported pointers with remote and unattached targets. The [allocation proof](../../test/proofs/working_copy_check.mjs) also covers encoded paths and bare fragments. These checks do not exercise a native picker.

Reproduce the letter check with `node test/proofs/metadata_view_check.mjs`, `node test/proofs/proposal_integrity_check.mjs` and `npx playwright test register-integrity --workers=2`. HSA 7711 starts as plaintext. The first byte baseline is the XML generated by the deterministic import, not an archival XML original. The browser check selects Wien, creates a place, checks its local ID, reopens the downloaded file and compares the next download byte for byte. The linked dateline case adds test anchors and checks a register correction separately. The [reference proof](../../test/proofs/reference_integrity_check.mjs) uses internal edge cases for deletion and witness edits.

The [byte harness](../../test/harness/_edition_bytes.mjs) decodes, parses and serializes the edition before comparison. The [edit matrix](../../test/proofs/edit_properties_check.mjs) constructs expected bytes independently and checks anchor resolution after reopening. The [register scale check](../../test/proofs/register_scale_check.mjs) exercises span projection on generated input, not a timing guarantee. The [proposal proof](../../test/proofs/proposal_integrity_check.mjs) tests acceptance provenance offline.

The [letter scenarios](../../test/e2e/register-integrity.spec.js) compare an annotated import with the expected XML and a second export after reopening. For HSA 7711, desktop input uses keyboard selection. The narrow viewport sets the selection programmatically and taps the action. It does not test native mobile selection handles. HSA 7711 has no linked scan, so its Facsimile tab stays disabled.

The [public TEI conversion](../../docs/data/editor/szd/NOTICE.md) supplies real page breaks, surface IDs, graphic URLs and zones. The test annotates Komotau, checks the requested graphic URL for every page and compares all bytes outside the expected place markup and register insertion. It reopens that export at 360 by 740, taps through the pages and compares the second download. Remote requests are intercepted and aborted before transmission. The repeated passage on the last pages is preserved as supplied. No scan content, transcription accuracy or zone alignment is inferred.

Run `npx playwright test --grep "facsimile references survive|facsimile viewer recovers|narrow facsimile navigation|local OpenSeadragon"` for this path, the keyboard check and the internal [viewer tests](../../test/e2e/app.spec.js). The latter use a local test image to check recovery and zone overlays, not a facsimile of the letter.

The independent harness separates text fidelity (L1), formal schema evidence (L2) and structural invariants (L3). A reference that is already invalid under the comparison schema can be assessed by comparing diagnostics around the intended change. Browser output remains subject to its mandatory current schema gate. The harness's negative self-test deliberately corrupts fixtures so a validator that misses loss cannot silently pass.

Exact-source checks compare complete expected strings or encoded downloads, preserving everything outside the declared edit. Round trips include no-op load/export, mutation, Undo and reopen. Prefixes, foreign namespace decoys, entity spelling, mixed content, duplicate IDs and attributes, unsupported encodings and stale selections expose unsafe assumptions.

| Contract | Deterministic evidence | Browser evidence |
| --- | --- | --- |
| Reading and canonical mutation | Parsing, literal text, dual readings, exact patches and source-preserving interchange | Inline/source edits, Undo and exact target download |
| Source-derived interface | Inventory and review-cache isolation, first-occurrence value order, compositional capabilities and conservative schema profiles | Type-diverse navigation and asynchronous reprojection without selection loss |
| Header, review and annotation | Scalar/XML boundaries, fingerprint scopes, namespace-aware review history, span grouping and pointer cleanup | Metadata, reviewer input, Markup/Notes navigation and discontinuous selections |
| Entries and witnesses | Encoding-specific scalar edits, ID-safe duplication, descendant-reference protection, batch currentness and explicit attestation | Creation, protected deletion, batch preview, witness reading, staged recovery and read-only guards |
| Generic register | [Register integrity](../../test/proofs/register_integrity_check.mjs) checks ambiguous targets, structured names, empty elements and local fragments | [Dateline correction](../../test/e2e/register-integrity.spec.js) uses the [public-domain letter](../../docs/data/editor/hsa-7711/README.md) with test annotations. Keyboard and touch scenarios check refused deletion, exact downloaded bytes, reopening and unchanged review status after schema validation. |
| Persistent project collection | Exact XML/BOM and schema preservation, path/identity checks, ZIP integrity and controller authorization | Companion changes, failed or delayed storage, reload, Working copy and package reopen |
| Schema and file output | Ordered schema decisions, dependency graphs, projection binding, cancellation and external-version checks | Valid downloads, invalid/unavailable refusal, late completion and native/fallback delivery |
| Intake and external services | Deterministic PAGE/text conversion, provider mapping and provenance | Import diagnostics, generated drafts and guarded asynchronous suggestions |

Proposal provenance (`resp`, `cert` and acceptance) is checked through apply, save, confirm and reopen in [proposal_provenance_roundtrip_check.mjs](../../test/proofs/proposal_provenance_roundtrip_check.mjs). The pending and the confirmed state each re-serialise byte-identically and validate against TEI All, the confirmed construct carries origin, certainty, acceptance and the confirming person, and a second confirmation leaves the first record unchanged.

The executable contracts live in [proofs](../../test/proofs) and [browser scenarios](../../test/e2e). [Architecture](../architecture.md) identifies the implementation boundaries; [data](application-data.md) specifies the expected serialized forms.

## State-transition regressions

Restoration tests inspect actual IndexedDB `sessions` writes, decoded by a [test helper](../../test/e2e/helpers/recovery-records.js) that does not use the application's own reader. The [recovery storage proof](../../test/proofs/recovery_storage_check.mjs) and the [persistence scenarios](../../test/e2e/persistence.spec.js) require a byte-identical round trip for a project and a single document through the Blob form, including CRLF, a leading U+FEFF and characters outside the Basic Multilingual Plane, the restore of a checkpoint written in the previous string format, a string form for a text with an unpaired surrogate, and a single write for edits captured while a write waits, which keeps the last edit. Every first checkpoint after Working-copy import must use the intended identity and contain images, source metadata, schemas and unfinished input together. Recovery failure must retain the visible document and keep later storage usable. The [editor chrome scenarios](../../test/e2e/editor-chrome.spec.js) make every recovery write fail and require the failure to stay named beside the file name across later edits, with the whole explanation readable in the footer. The same scenarios cover Ctrl+S through the Save action, the unsaved word beside a shortened file name, the accessible name of the view-mode toggle and the placement of the selection popover in a short and a tall reading pane. Duplicate recovery entries, a partial initial checkpoint or an imported dirty baseline lost by Undo are failures. A save confirmation can be overwritten by a debounced check that fires after it, so saving runs the pending check first. The browser check of the core's starting state, `core/test/browser-check.mjs`, which came with the import of the SZD editor, holds checks of the status after a save that follows an edit. They have not run in this repository, because the run ends at the first lookup in the authority service, which comes before them ([core README](../../core/README.md#checks)). The frozen application has no such test.

[Project transition scenarios](../../test/e2e/project-transition-safety.spec.js) delay recovery while text or attachments change. The attempted switch must refuse the stale transition and preserve the changed collection. Other cases replace a document while custom-schema file reading is pending, ensuring the old choice cannot affect the new session. Newly created registers and imported drafts receive their own schema settings; outgoing companions retain theirs.

[Project package scenarios](../../test/e2e/wenzelsbibel-project.spec.js) test the complete collection. A bad companion, cancellation or changed captured state must prevent a download. Successful reopen compares every XML payload and retained per-file metadata. Native Save is tested against its document-local contract; no test implies a filesystem transaction across separate files.

## Schema runtime evidence

Resource discovery and engine execution are separate assertions. RelaxNG `include` and `externalRef`, and XSD `include`, `import` and `redefine`, exercise served and granted-folder paths, nested dependencies, cycles, encoded filenames and missing resources. Resolved synthetic grammars run through the actual engine. Missing dependencies must produce an unavailable result and block output.

Raw Schematron covers the supported XPath 1.0 features alongside explicit refusal of unsupported semantics. Compiled stylesheets must produce SVRL; arbitrary XML output and absent `XSLTProcessor` are unavailable conditions. [Data](application-data.md#schema-set-and-validation-result) owns the feature boundary.

Authorization cases change the source revision, document object, target projection or schema key after validation and require refusal of the prior result. Inline-GND validates its exact target projection while preserving the working document. Reset and restore abort obsolete work. Manual validation must start again after cancellation or runtime failure.

[Worker proofs](../../test/proofs/schema_worker_check.mjs) exercise request correlation, dependency transport, cancellation, late messages and restart. [Cache proofs](../../test/proofs/schema_result_cache_check.mjs) alter XML, main grammar and included grammar independently, mutate caller-owned inputs during asynchronous work and exceed the bounded successful-result cache. No invalid result may become reusable authorization.

[The browser worker probe](../../test/e2e/schema-worker.spec.js) measures heartbeats during real schema compilation, emits preparation and validation phases, compares the authorized download and rejects an invalid subsequent revision. Cold validation has an explicit fixture-specific budget; ordinary interaction and reused-result checks retain their own bounds. Timings belong to the measured source, browser and environment. The full original source is validated without vocabulary pruning or schema reduction.

## Browser and deployment scope

The normal [Playwright configuration](../../playwright.config.js) builds and serves the production artifact in Chromium and Firefox. The application declares `baseline widely available` through Browserslist. Native file APIs are detected capabilities; their absence exercises the portable fallback and does not justify skipping the editing workflow.

A run against directly served `docs/` establishes that source-delivery path only. The [source-browser diagnostic configuration](../../reports/source-browser-check.config.mjs) complements the production gate. GitHub Pages deployment and CI build artifacts follow the distinct [integration contract](application-integration.md#browser-files-and-deployment).

Public-example scenarios exercise actual missing-source responses and HTML with HTTP 200, ensuring a soft error cannot become an edition. Because the Playwright server runs on a loopback host, where every example is available, one scenario serves the build under a routed HTTPS host name and requires that only the examples in `FEATURES.publicExamples` load there and appear in the Load menu. The start-page scenario checks one primary button, the example link, a gallery card per entry of `derivations.json` with an open link only for an entry with a URL, the status link, and the automated accessibility floor in the dark scheme. The [derivations proof](../../test/proofs/derivations_check.mjs) in the Node gate checks the gallery data against the headings of [derivation](../derivation.md#case-register) and the files under `docs/`. Facsimile checks resolve the actual image URL, decode pixels and await a newly created overlay. An HTTP response or viewer container alone is insufficient evidence of image rendering.

Axe cannot see every accessibility property, so further checks cover the gaps. The [editor chrome scenarios](../../test/e2e/editor-chrome.spec.js) require that Tab indents in the XML source while Shift+Tab, and Tab after Escape, move focus out. The [contrast proof](../../test/proofs/contrast_tokens_check.mjs) computes the ratios of the text and focus tokens, including the syntax colours that lie under the transparent source textarea, and the [separator proof](../../test/proofs/ui_separator_check.mjs) refuses the middle dot as a separator in interface sources. The [TEI root proof](../../test/proofs/tei_root_check.mjs) requires a plain message for an empty file or another root element, and the [timeout proof](../../test/proofs/llm_timeout_check.mjs) requires that a provider which never answers ends in a named timeout while a user cancel keeps its own error. The [error proofs](../../test/proofs/llm_errors_check.mjs) check the sentences for provider failures, and the [parse error proof](../../test/proofs/xml_errors_check.mjs) runs on parser texts recorded from both engines. The [audit scenarios](../../test/e2e/audit-fixes.spec.js) cover word-level correction by double-click, recovery after reloading a deep-linked example, the busy output buttons, readable well-formedness messages, menu and dialog keyboard behaviour, accessible names and reflow at 320 px.

## Real material and reproducibility

Committed fixtures cover compositional source structures such as paginated dictionaries, drama, speech, correspondence, apparatus, facsimile-only TEI, source documents and simultaneous navigation channels. Structural twins provide repeatable interactions without redistributing protected source material. [Data](application-data.md#source-material-and-rights) records source and licence boundaries.

| Input | Evidence enabled when supplied |
| --- | --- |
| `WB_CODEX` | Complete codex engine fidelity, word and normalization behaviour, source profile, image/zone resolution and opt-in browser editing/output |
| `WB_IMAGES` | Original image-annotation model and browser round trips |
| `WB_PAGE_ROOT` | Real PAGE/METS import mapping and source-integrity checks |
| `UFBAS_TEI` | Complete Urfehde navigation, header, review, output and Axe workflow in both browsers |
| Optional Hersch/SZD sources | Their explicitly declared corpus and interchange proofs |

Real browser cases modify temporary working copies and compare the expected complete output. The codex case validates an explicitly repaired copy, then packages that identical codex with the original image-annotation file and compares decoded payloads. Original sources must remain unchanged. A real-object claim requires that object's presence in the recorded run; synthetic success cannot establish it.

The strict evaluator records available inputs, file or directory hashes, repository content, Git revision, toolchain and browser versions before execution. It rechecks captured source and repository hashes at completion, including failed runs. Changed or unreadable captured inputs fail evaluation. Linux CI provides the clean-checkout check with committed synthetic assets and no local originals.

## Running the gates

Use the pinned Node/npm versions in [package.json](../../package.json), Python with the harness dependency and installed Playwright browsers. `npm run verify` stops before its first step when the running Node or npm release differs from the pin (`test/verify.mjs`); whether the gate should accept a version range is an open operator decision in the [plan](application-plan.md#operator-decisions-from-the-workshop-audit). [The test README](../../test/README.md) supplies installation and focused commands.

The pinned Playwright release bundles an older Chromium than current browsers. A recovery write that this Chromium accepts can be refused by a newer one, as the Wenzelsbibel codex showed in a newer Chromium's in-memory storage, which Playwright's default browser contexts and private windows use. The suite therefore does not establish that a large checkpoint fits the storage of a current browser. That claim needs a run with a newer Chromium in a fresh context against the real codex, outside the pinned matrix.

```powershell
npm run evaluate:editorial
```

This is the strict local and CI completion gate. It runs required Node proofs, the independent harness and negative self-test, curated JavaScript typechecking, Biome, the production build and the complete browser matrix. It uses one browser worker, zero retries and forbids focused-only tests. A retry that later passes cannot hide the first failure.

Only exact source-dependent omissions and the Chromium instance of the Firefox-specific scenario are allowed. Their names and source-presence conditions are encoded in [evaluation-inputs.mjs](../../test/evaluation-inputs.mjs) and [evaluation-results.mjs](../../test/evaluation-results.mjs). Unexpected skips, missing executions, interruptions, flaky outcomes or infrastructure failures fail the evaluator. Optional full-corpus sweeps remain outside the default gate and run through `npm run verify:full-corpus`.

The [configured letter folder scenario](../../test/e2e/register-integrity.spec.js) skips Firefox by design, and that skip is not on the strict evaluator's allowlist, so a focused Chromium pass cannot establish a clean full evaluation.

For the real Wenzelsbibel evaluation, provide all required originals explicitly.

```powershell
$env:WB_CODEX = 'C:/path/to/codex-2759.xml'
$env:WB_IMAGES = 'C:/path/to/Bildannotationen.xml'
$env:WB_PAGE_ROOT = 'C:/path/to/PAGE-export'
npm run evaluate:editorial -- --real
```

Missing required real inputs fail immediately. Set `UFBAS_TEI` separately to include the Urfehde case. `--editorial-only` narrows browser selection while retaining offline gates; its report must state that narrower scope. `--repeat=2` repeats each selected case rather than retrying failures.

`evaluation.json`, `playwright.json`, logs and browser reports reside under ignored `node_modules/.tmp/evaluation/`; traces also use `test-results/`. The [checks workflow](../../.github/workflows/checks.yml) uploads only these selected report directories, explicitly includes hidden paths and retains synthetic CI evidence for seven days. Local real-source traces remain outside publication artifacts.

The pinned repository compiler is the only typecheck entry. Missing required tools fail verification. Type coverage follows [jsconfig.json](../../jsconfig.json); a successful curated check does not claim that every application controller is a checked root.

## Source-first library checks

The paused source-first library under `src/` has its own Node tests and type check, separate from the legacy gate. `test/core/` checks the DOM-free core (offset translation, formatting, the plain-text starter, the proposal splice, the outline, entity classes, element summaries and the browser-independent well-formedness reason), `test/editor/` checks the shared CodeMirror configuration (no automatic closing tags, F.5), and `test/validate/` checks the schema worker client and the libxml2-wasm runtime against vendored schemas. The type check runs strict TypeScript over `src/` through [tsconfig.json](../../tsconfig.json). The browser assertions on the shared editor configuration, that the drawn selection carries the selection token, the native selection stays transparent and wrapping hangs continuation lines without changing text, ran in the check of prototype A and have no browser check until the app shell has one ([plan](application-plan.md#rebuild-phase)).

```powershell
npm run test:src
npm run typecheck:src
```

`npm run test:src` runs `node --test "test/core/*.test.mjs" "test/editor/*.test.mjs" "test/validate/*.test.mjs"`, and Node 22 needs the quoted glob form. Biome covers `src/` through `npm run check:biome`. The [checks workflow](../../.github/workflows/checks.yml) runs these steps beside the editorial evaluation.

## Editorial acceptance boundary

Automated evidence establishes the exercised byte, schema, state and interaction contracts. Entity identification, normalization, witness interpretation, review rationale, project-schema adequacy and model proposals require scholarly assessment. A release or project-specific user acceptance must identify that additional evidence and cannot be inferred from a technical run.

## Complete SZD research drafts

`test/e2e/szd-research-refactor.spec.js` accepts the external `SZD_REFACTOR_TEI` directory. The directory must contain the complete ten-object development export and retain the adjacent local image source layout. Each case opens one full document, loads its local facsimile through an intercepted source URL, changes a page number, downloads the edited TEI and compares every byte against that single declared mutation. It also undoes the change, checks the original download, reopens the edited output and downloads it again. Both saved states retain the source payload, text, image references and annotations outside that explicit mutation. The pipeline separately executes its project Schematron, source-fingerprint and assertion-grounding checks. The test does not accept semantic proposals or claim scholarly correctness; source-profile adequacy remains an external project judgment. Missing external data are explicit and must not be reported as executed evidence.

The optional `szd_research_refactor_check.mjs` proof reads the same external exports and verifies that native span resolution recovers every evidence quote and preserves proposal status. A small generated Unicode and cross-line fixture extends those boundaries beyond the natural candidate spans.

## Local SZD mapping checks

`npm run test:szd-mapping` exercises the page draft and working-copy contracts; the regular `npm run verify` gate invokes the same suites. Synthetic cases check exact source preservation, overlapping roles, contradictory absence, Unicode and line-ending boundaries, source-bound restoration, storage failures and stale-tab writes. The serializer is checked against the bundled TEI All schema. When the local dataset is present, every displayed page and both recorded proposal sources are included in the schema and source-preservation checks. A missing local dataset is reported as a skipped real-source test; synthetic coverage remains required.

The [dated closeout report](../../reports/szd-mapping-closeout-2026-09-19.md) records the actual browser checks and their scope, including selection, confirmation, Undo, valid and rejected restoration, and handoff to the existing editor. This development view is outside the production browser matrix. The checked draft has page-level anchored roles and an image reference. It does not certify complete correspondence encoding, correct OCR, calibrated model scores or scholarly acceptance.
