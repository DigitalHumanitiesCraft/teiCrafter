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
updated: 2027-01-01
language: en
topics: ["[[Software Testing]]", "[[TEI XML]]"]
related: [specification, architecture, plan, journal]
---

# teiCrafter Testing

The core is tested by unit tests, browser cases in Chromium and an independent comparison of bytes. The target, one command that runs the [mandatory check](specification.md#mandatory-check), is built for [version 1.0](plan.md#release-candidate-and-version-10).

## Running the checks

For a local preview of the public site run `node test/serve.mjs --pages` and open `http://127.0.0.1:8000/`. The landing page links to the external SZD demo. To test the local example independently, open `/editor.html?doc=data/wordsworth-song.tei.xml` on the same server. Without `--pages` the root opens the editor directly. The [landing test](../test/browser/pages.test.mjs) compares the prompt with the guide and simulates both clipboard outcomes. It does not contact the demo or verify a deployment.

All commands run from the repository root and are listed with their flags in [AGENTS.md](../AGENTS.md#commands). They require Node (the workflow pins 24.13.0) and, for the fidelity comparison, Python 3.12 with lxml 5.4.0. `npm ci` installs Playwright as the only test dependency, and `npx playwright install chromium` installs its browser. The editor itself needs none of these.

| Command | What it runs | Scope |
| --- | --- | --- |
| `npm run unit` | `node:test` suites under `test/unit/` | Parser-checked XML scanning, escaping, save path, working state, actions and registry, proposals, text view, schema and Schematron rules, companions, apparatus, registers, labels, edition checks, core manifest, and core boundary |
| `npm run browser` | Playwright suites under `test/browser/`, one file at a time | Real-key Chromium workflows across the test editions covering opening, saving, data safety, editing, validation, facsimile and zones, registers, apparatus, companion saves, folders, and both interface languages |
| `npm run fidelity` | `tools/fidelity/fidelity.py` and its unit tests | Independent byte comparison confirming that an unedited save returns the exact bytes of each corpus file |
| `python tools/fidelity/fidelity.py --plant KIND` | Fidelity comparison with a planted normalisation | Proves the comparator fails on normalised line endings, resolved character references, rewritten empty elements, and removed byte order marks |
| `npm run check` | Unit, browser, and fidelity in order | Full local verification suite |

The job `core` of `.github/workflows/checks.yml` runs the first four on every push. A browser run is never started beside another full run, because both share the machine and the cases have time limits. The first check against TEI All is slow on a loaded computer, so a case that waits for it needs a generous limit.

`npm run edition` checks the example edition against its annotation document via `tools/check-edition.mjs`, and `npm run unit` exercises the same tool on the example edition, the SZD edition, and planted faults alongside `tools/check-proposals.mjs` on a letter of that edition and `tools/update-core.mjs` on copies of the core. The updater test proves that a repeated update rewrites no file and that a changed state under the same version number is still updated.

The core boundary check runs inside `npm run unit`. `tools/core-manifest.mjs` fails when a file under `docs/core/` differs from `MANIFEST.sha256`, is missing, or is added, and `tools/check-structure.mjs` fails when any module other than `boot.js` imports the edition or when a core file names an edition, holding, or project-specific authority service. Both are verified to fail on planted faults in a scratch copy of the core.

### Pattern timeouts

The [browser cases for TC-VAL-04](../test/browser/limits.test.mjs) use the example letter and its action registry. On opening, the worker reports the deletion marker before timing out. After typing, the test withholds the reply before any step is reported. F8 must then give the general cause. Wait for the new check to run because the old unchecked label may persist during the typing pause. Both outcomes block acceptance. A failed marker must leave the XML intact.

After a suggestion timeout the person action opens a dialog without checking a marker. The addition checks its own marker separately. Wait for the menu to close and compare the entire XML in each case. The worker limit and the main-thread responsiveness bound are independent of the test runner's wait for the interface.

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
| `test/editions/words/` | Word-level markup (`w`) and a Spanish parliamentary speech with `@join` and empty contraction elements, covering multi-word passages, short-timeout TEI All validation, XML view without auto-closed end tags and with folded `xml:id`/`facs`, and `@lemma` word model with `reserved.json` via `?doc=` or drop (TC-EDT-03, TC-FID-04, TC-EDT-18). `word-letters.test.mjs` serves it with the slots for letters, kept elements and split readings added, `word-proposal.test.mjs` with a table of letters for the word field, `pairs.test.mjs` with paired readings and their normalised form, and `folder-wide.test.mjs` with a folder and a table of letters for the search (TC-EDT-21) |
| `test/editions/manuscript/` | Manuscript layout in the text view on a two-column codex with zones, a header line, and no `cb/@n` (TC-EDT-14) |
| `test/editions/codex/` | External image service for `graphic/@url`, cross-document line zones (TC-VAL-07, TC-FAC-03, TC-FAC-04), facsimile and apparatus companions with mocked folder save failures (`kodex-buch.xml`, TC-EDT-15, TC-SAV-08), `listApp` stand-off comments with nested, shared, and unresolved entries (`kodex-kommentar.xml`, TC-EDT-19), editor record, uncertain-reading open work, and cross-document project rules |
| `test/editions/apparatus/` | Same-file `noteGrp` critical notes pointing with `@target` and `@targetEnd`, exercising the second pattern of the `apparatus` slot |
| `test/editions/books/` | Two-book codex and split book files (`div` with `xml:id`) for per-division working state (TC-SAV-09), passage navigation (TC-EDT-16), and opened folder documents (TC-EDT-17) |
| `test/editions/counted/` | A book in chapters and verses with a missing and a transposed number, a page break between two verses, comment anchors and a reference to a verse, and a book in which nothing is counted yet (TC-EDT-20) |
| `test/editions/drawings/` | Invented garden notebook in two documents with drawn page images and an attached file of descriptions, covering overlapping, repeated and undescribed regions and passages with a missing end, on another page and in the other document (TC-FAC-06) |
| `test/editions/comments/` | Two documents of an opened folder with word-level markup and comments in companions, for the comment field, open notes and their work file (TC-EDT-25). `folder-program.test.mjs` serves this folder, `drawings/` and `register/` through a program (`folder.open`) for what such a program is told and gives back (TC-EDT-17) |
| `test/editions/register/` | Letter with a register file of persons and places for the register panel and new entries persisted on save (TC-REG-03, TC-REG-04), served with `template/edition/authorities.js` and recorded answers in `test/unit/authority-answers/` for the search in authorities (TC-REG-05), with further links for the proposals (TC-REG-06), and by `folder-wide.test.mjs` as a folder of two letters for changes of an entry in all documents (TC-REG-07) |

Every test edition except `docs/`, `test/editions/apparatus/` and `test/editions/drawings/` uses `de`, and unit suites that assert German strings configure it through `test/unit/german.mjs`. The toolbar suites run in both languages.

The browser suites require no network. Image and authority services of the SZD and codex editions are stubbed inside the test context, and any other external request is aborted and recorded, failing the suite. Saving writes to an in-page file-handle stand-in whose disk is a byte array so suites compare the exact bytes written. A check fails when the SZD document index is stale against its files.

For TC-FAC-01, [the browser test](../test/browser/limits.test.mjs) holds back the red page image of a letter until a second letter shows its blue page. It samples the centre of the viewer in screenshots before and after the red image arrives. The centre must stay blue. Opening the first letter again must turn it red. The IIIF manifests name whole images, so the case leaves individual tiles of a zoomed page untested.

`npm run size` measures the editor at growing document sizes with the SZD edition served and is a measurement rather than a pass/fail check.

The zone tests compare the selected line with the target returned from the image. Include a missing pointer after a valid line, a line break with an explicit end tag, indented word markup and an empty line before another target. The browser case exercises recovery after returning to a resolved line.

The time-limit cases of TC-VAL-04 count the turns of the event loop and the keys that reach the document while a pattern runs in the worker. The longest pause of the page in milliseconds would measure the speed of the machine as well.

## Several persons

`test/unit/handin-simulation.mjs` lets two or three persons make random edits with the functions of the editor, hand in in random order and in the same moment, and fetch again. Each result is compared with an expectation that is computed from the words, marks, comments, notes and sections of the three texts by its own reader and does not call the merge. It fails when a change is lost, a byte outside the changes differs, two changes of one word come together without a stop, or a notice is missing. A stop the expectation does not call for is counted and does not fail. The unit suite runs a fixed set of seeds.

`test/unit/git-servers.mjs` holds the stand-ins for GitLab and GitHub ([rule for stand-ins](#stand-ins-for-a-server)). They show that the stores agree with the documentation as read, and nothing about a real server. The tests of the stores break the connection at every request of a hand-in in turn and let the computer sleep before every file the folder store replaces. `node test/try-store.mjs` ([arguments](../AGENTS.md#commands)) runs the sequence on a real repository on GitHub or GitLab with example texts of the core. It writes into a new folder of the repository and leaves it there, so it runs only on a repository made for it and after its owner agreed.

## The fidelity chain

`fidelity.py` uses the standard library and lxml and shares no code with the editor (TC-FID-01). `test/fidelity/bind.mjs` opens each corpus file in Chromium through `?doc=`, saves without an edit, and records both the bytes handed to the stubbed file handle and the text held by the editor. The selection rule, feature matrix, and manifest stand in `tools/fidelity/CORPUS.md` and `manifest.json`, and the [public corpus](specification.md#public-corpus) states what the first corpus covers. Applying a raw change, which TC-FID-02 requires, is not bound yet.

## Adding a test

A correction closes with a regression test that failed before the correction, and its title names the promise to the user. A unit test goes under `test/unit/` when the logic runs without a page, which holds for every module free of the DOM. A browser case goes under `test/browser/` when the behaviour needs keys, focus, a worker, or the save path, and it uses the server and the file-handle stand-in of `harness.mjs`. A test cites the identifier of the requirement it checks. A test fixture shows that the code does what the test says and nothing about real data.

### Room of the controls

A case that measures whether controls fit runs with the font of the machine and with `WIDE_FONT` of `harness.mjs`, because the system font of the Linux runner is wider than Segoe UI and a case that passes on Windows can fail there.

### Stand-ins for a server

A stand-in for a server names the source of each answer it gives, which is a page of the documentation, a file of the source code of the server or a recorded answer. Without a source the test only repeats what its author assumed about the server, and code and stand-in can share the error. `test/unit/git-servers.mjs` names the source beside each answer and [data](data.md#documentation-of-the-servers) lists the pages, and `test/unit/authority-answers/` holds recorded answers. Where the documentation is silent, the stand-in says so.

### Waiting in a browser check

A browser check waits for a state it can read in the page, such as a text in the status area, a closed dialog or the bytes in the stand-in for the disk. A fixed pause is too short on a loaded computer and too long on a free one. The limit of such a wait only ends a hanging case, so it is generous.

A pause remains where the page shows no sign of the state. CodeMirror takes no choice from its suggestion list within 75 ms after the list opens (its `interactionDelay`), so that nobody chooses by accident, and an open list does not show whether this time has passed. A check of the suggestion list therefore waits longer than that after the list appears and before it presses a key. Several older cases still use fixed pauses.

### Typed characters in Firefox

In Firefox, Playwright text insertion drops the control character U+0001 before it reaches the page (observed 2026-09-05), so a case for a forbidden character sets the value and dispatches the input event there.

### Review of a change

A package that changes where or when the editor writes is read by a reader with a fresh context before its commit ([AGENTS.md](../AGENTS.md#work-package-procedure)). Faults planted in a scratch copy show that a test can fail.

## Not checked today

- Browsers other than Chromium, and the download path in Firefox (TC-NFR-02). Runs of the former application with the same validation library found the first validation against TEI All several times slower in Firefox than in Chromium, on one Linux run of 2026-09-11 about 59 s against 10 s. The core ends a validation after 60 s, so a first validation in Firefox may be reported as not checked, and the time is to be measured there before the limit is fixed.
- Real file and folder handles of the File System Access API, among them a save over several files into a folder. The folder store runs on the origin private file system only.
- The stores for GitLab and GitHub against a real server, including the sign-in and the headers a browser needs from another address.
- Input methods on a real keyboard and a real pointer drag.
- A type check and a lint of `docs/core/`.
- The named checks of the mandatory check other than the fidelity comparison, the boundary of the core and the [predecessor comparison](#predecessor-comparison). No check compares the identifiers of the requirements with those named in the tests, and several tests name none.

## Direction for the refactoring

The operator set on 2026-12-16 the direction in which the tests become more compact after version 0.2.0. Until then no case is removed.

- A quick run for every change, and the full run before a commit that changes the save path and before a release.
- One test per promise to the user instead of many per correction.
- The mandatory check keeps the checks of the [three proofs](project.md#completion-of-version-10) and of the fidelity of saving. The other checks become ordinary tests or move behind version 1.0.
- A test is removed only when another one fails for the same fault.
