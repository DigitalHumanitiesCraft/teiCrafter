---
title: teiCrafter Testing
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
status: active
created: 2026-12-16
updated: 2026-12-21
language: en
topics: ["[[Software Testing]]", "[[TEI XML]]"]
related: [specification, architecture, plan, journal]
---

# teiCrafter Testing

This document describes how the core is tested today, how a test is added, and what no check covers. The target, one command that runs the [mandatory check](specification.md#mandatory-check), is built for [version 1.0](plan.md#release-candidate-and-version-10).

## Running the checks

All commands run from the repository root and are listed with their flags in [AGENTS.md](../AGENTS.md#commands). They require Node (the workflow pins 24.13.0) and, for the fidelity comparison, Python 3.12 with lxml 5.4.0. `npm ci` installs Playwright as the only test dependency, and `npx playwright install chromium` installs its browser. The editor itself needs none of these.

| Command | What it runs | Scope |
| --- | --- | --- |
| `npm run unit` | `node:test` suites under `test/unit/` | Parser-checked XML scanning, escaping, save path, working state, actions and registry, proposals, text view, schema and Schematron rules, companions, apparatus, registers, labels, edition checks, core manifest, and core boundary |
| `npm run browser` | Playwright suites under `test/browser/`, one file at a time | Real-key Chromium workflows across the test editions covering opening, saving, data safety, editing, validation, facsimile and zones, registers, apparatus, companion saves, folders, and both interface languages |
| `npm run fidelity` | `tools/fidelity/fidelity.py` and its unit tests | Independent byte comparison confirming that an unedited save returns the exact bytes of each corpus file |
| `python tools/fidelity/fidelity.py --plant KIND` | Fidelity comparison with a planted normalisation | Proves the comparator fails on normalised line endings, resolved character references, rewritten empty elements, and removed byte order marks |
| `npm run check` | Unit, browser, and fidelity in order | Full local verification suite |

The job `core` of `.github/workflows/checks.yml` runs the first four on every push. Browser runs are never started beside another full run because they share machine resources and time limits.

`npm run edition` checks the example edition against its annotation document via `tools/check-edition.mjs`, and `npm run unit` exercises the same tool on the example edition, the SZD edition, and planted faults alongside `tools/update-core.mjs` on copies of the core.

The updater test sets an earlier modification time on a copied module and its manifest. Both times must survive a repeated update. A separate case changes files under the same version number to check that an older recorded state still updates.

The core boundary check runs inside `npm run unit`. `tools/core-manifest.mjs` fails when a file under `docs/core/` differs from `MANIFEST.sha256`, is missing, or is added, and `tools/check-structure.mjs` fails when any module other than `boot.js` imports the edition or when a core file names an edition, holding, or project-specific authority service. Both are verified to fail on planted faults in a scratch copy of the core.

### Predecessor comparison

Run `node test/predecessor.mjs ../szd-teiCrafter` with a trusted local SZD clone containing commit `2db102b`, Chromium and `tar`. This check runs separately from `npm run check`. It extracts the pinned editor into a temporary directory, serves both editors on loopback and blocks external requests. The fixture keeps the header of the public SZD letter and substitutes a short test paragraph for the body.

The script selects text through CodeMirror and operates the editor controls in Chromium. It compares the bytes received by the simulated file handle after each [scripted edit](plan.md#takeover-by-szd-teicrafter), once with LF and once with CRLF. A fixed date and editor code make the work records comparable. The [documented translation](specification.md#mandatory-check) is checked literally. The separate function tests exercise the LF input expected by the header code. Neither check establishes behaviour on an actual file system or scholarly acceptance of the sample.

## Test editions and the server

Browser suites serve `docs/core/` together with an edition folder through `test/serve.mjs` ([AGENTS.md](../AGENTS.md#commands)). The test editions hold invented texts unless their `NOTICE.md` states otherwise.

| Edition | Primary scope |
| --- | --- |
| `test/editions/szd/` | Full-featured SZD edition filling most slots, including Schematron project rules (TC-VAL-02, TC-VAL-03), serving most browser suites |
| `docs/` | English example edition verified to offer only its three configured elements |
| `test/editions/default/` | Absent slots, opening a local file, new documents, and an edition whose slots fail schema validation |
| `test/editions/images/` | Minimal edition (name and language only) with an account notebook and local page images for TEI-based facsimiles and table cells under core defaults |
| `test/editions/marks/` | Marks of arbitrary elements whose kinds and allowed values come from TEI All |
| `test/editions/words/` | Word-level markup (`w`) and a Spanish parliamentary speech with `@join` and empty contraction elements, covering multi-word passages, short-timeout TEI All validation, XML view without auto-closed end tags and with folded `xml:id`/`facs`, and `@lemma` word model with `reserved.json` via `?doc=` or drop (TC-EDT-03, TC-FID-04, TC-EDT-18) |
| `test/editions/manuscript/` | Manuscript layout in the text view on a two-column codex with zones, a header line, and no `cb/@n` (TC-EDT-14) |
| `test/editions/codex/` | External image service for `graphic/@url`, cross-document line zones (TC-VAL-07, TC-FAC-03, TC-FAC-04), facsimile and apparatus companions with mocked folder save failures (`kodex-buch.xml`, TC-EDT-15, TC-SAV-08), `listApp` stand-off comments with nested, shared, and unresolved entries (`kodex-kommentar.xml`, TC-EDT-19), editor record, uncertain-reading open work, and cross-document project rules |
| `test/editions/apparatus/` | Same-file `noteGrp` critical notes pointing with `@target` and `@targetEnd`, exercising the second pattern of the `apparatus` slot |
| `test/editions/books/` | Two-book codex and split book files (`div` with `xml:id`) for per-division working state (TC-SAV-09), passage navigation (TC-EDT-16), and opened folder documents (TC-EDT-17) |
| `test/editions/register/` | Letter with a register file of persons and places for the register panel and new entries persisted on save (TC-REG-03, TC-REG-04) |

Every test edition except `docs/` and `test/editions/apparatus/` uses `de`, and unit suites that assert German strings configure it through `test/unit/german.mjs`. The toolbar suites run in both languages.

The browser suites require no network. Image and authority services of the SZD and codex editions are stubbed inside the test context, and any other external request is aborted and recorded, failing the suite. Saving writes to an in-page file-handle stand-in whose disk is a byte array so suites compare the exact bytes written. A check fails when the SZD document index is stale against its files.

`npm run size` measures the editor at growing document sizes with the SZD edition served and is a measurement rather than a pass/fail check.

## The fidelity chain

`fidelity.py` uses the standard library and lxml and shares no code with the editor (TC-FID-01). `test/fidelity/bind.mjs` opens each corpus file in Chromium through `?doc=`, saves without an edit, and records both the bytes handed to the stubbed file handle and the text held by the editor. The selection rule, feature matrix, and manifest stand in `tools/fidelity/CORPUS.md` and `manifest.json`, and the [public corpus](specification.md#public-corpus) states what the first corpus covers. Applying a raw change, which TC-FID-02 requires, is not bound yet.

## Adding a test

A correction closes with a regression test that failed before the correction, and its title names the promise to the user. A unit test goes under `test/unit/` when the logic runs without a page, which holds for every module free of the DOM. A browser case goes under `test/browser/` when the behaviour needs keys, focus, a worker, or the save path, and it uses the server and the file-handle stand-in of `harness.mjs`. A test cites the identifier of the requirement it checks. A test fixture shows that the code does what the test says and nothing about real data. In Firefox, Playwright text insertion drops the control character U+0001 before it reaches the page (observed 2026-09-05), so a case for a forbidden character sets the value and dispatches the input event there.

A package that changes where or when the editor writes is read by a reader with a fresh context before its commit ([AGENTS.md](../AGENTS.md#work-package-procedure)). Faults planted in a scratch copy show that a test can fail.

## Not checked today

- Browsers other than Chromium, and the download path in Firefox (TC-NFR-02). Runs of the former application with the same validation library found the first validation against TEI All several times slower in Firefox than in Chromium, on one Linux run of 2026-09-11 about 59 s against 10 s. The core ends a validation after 60 s, so a first validation in Firefox may be reported as not checked, and the time is to be measured there before the limit is fixed.
- That a page image is drawn. The cases of the facsimile pane assert the HTTP answers and the absence of a message, and neither shows that an image appears.
- Real file and folder handles of the File System Access API, among them a save over several files into a folder, and the origin private file system.
- Input methods on a real keyboard and a real pointer drag.
- A type check and a lint of `docs/core/`.
- The named checks of the mandatory check other than the fidelity comparison and the boundary of the core.

## Direction for the refactoring

The operator set on 2026-12-16 the direction in which the tests become more compact after version 0.2.0. Until then no case is removed.

- A quick run for every change, and the full run before a commit that changes the save path and before a release.
- One test per promise to the user instead of many per correction.
- The mandatory check keeps the checks of the [three proofs](project.md#completion-of-version-10) and of the fidelity of saving. The other checks become ordinary tests or move behind version 1.0.
- A test is removed only when another one fails for the same fault.
