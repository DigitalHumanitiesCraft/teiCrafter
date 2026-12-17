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
status: draft
created: 2026-12-16
updated: 2026-12-17
language: en
topics: ["[[Software Testing]]", "[[TEI XML]]"]
related: [specification, architecture, plan, journal]
---

# teiCrafter Testing

This document describes how the core is tested today, how a test is added, and what no check covers. The target, one command that runs the [mandatory check](specification.md#mandatory-check), is built for [version 1.0](plan.md#version-10).

## Running the checks

The checks run from the repository root. They need Node (the workflow pins 24.13.0) and, for the fidelity comparison, Python 3.12 with lxml 5.4.0. `npm ci` installs the one test dependency, Playwright, and `npx playwright install chromium` its browser. The editor itself needs none of this.

| Command | What it runs | What it shows |
| --- | --- | --- |
| `npm run unit` | `node:test` cases under `test/unit/` | The scanner and its callers against a parser, escaping, the save path, the working state, actions and registry, proposals, the text view, line comparison, the document index, well-formedness through libxml2, the worker client, the slot check of an edition, the label files in both languages, the reading of a schema, templates and text import, the edition check and the update of a core, and the boundary of the core |
| `npm run browser` | Named cases under `test/browser/`, one file at a time | The editor driven with real keys in Chromium: opening, saving in place and by download, data safety, edits, the text view, state and acceptance, review and registry, markers and conflicts, limits, the document list, the toolbar, the default edition, the example edition, marks of any element, further elements, letter parts, explanations, new documents, page images and table cells, and both interface languages |
| `npm run fidelity` | `tools/fidelity/fidelity.py` and its own unit tests | An unedited save returns the bytes of each corpus file |
| `python tools/fidelity/fidelity.py --plant KIND` | The comparison with a planted normalisation | It fails on normalised line endings, a resolved character reference, a rewritten empty element and a removed byte order mark |
| `npm run check` | Unit, browser and fidelity in order | |

The job `core` of `.github/workflows/checks.yml` runs the first four on every push. Browser runs are not started beside another full run, because they share the machine's resources and time limits.

`npm run edition` runs `tools/check-edition.mjs` on the example edition with its annotation document, and the unit tests run the same check on the example and the SZD edition and on planted faults, together with `tools/update-core.mjs` on copies of the core.

The boundary of the core is part of `npm run unit`. `tools/core-manifest.mjs` fails when a file under `docs/core/` differs from `MANIFEST.sha256`, is missing or is added, and `tools/check-structure.mjs` fails when a module other than `boot.js` imports the edition or a core file names an edition, a holding or an authority service of one project. Both are shown to fail on a planted fault in a copy of the core.

## Test editions and the server

The browser cases serve the core with an edition folder through `test/serve.mjs`, which composes `core/` from `docs/` with `edition/` and `data/` from the folder it is given. At `/` it serves the `index.html` of that folder where it loads `core/js/boot.js`, so an edition's own page and stylesheet are tried, and otherwise `docs/editor.html`. Most cases use the SZD edition under `test/editions/szd/`, because it fills every slot. The edition under `test/editions/images/` fills only its name and holds an invented account notebook with two page images beside it, for the facsimile of the TEI file and for table cells under the defaults of the core. The default edition under `test/editions/default/` is tested for absent slots, for opening a file of the computer, for new documents and for an edition whose slots fail the check. The example edition under `docs/` speaks English and is tested for offering its three elements and nothing else, and `test/editions/marks/` for marks of any element, whose kinds and values come from TEI All. The SZD, default, images and marks editions set the language `de`, and the unit cases that read German texts set it through `test/unit/german.mjs`. The toolbar cases run in both languages. `node test/serve.mjs --edition DIR` serves any edition for a look in the browser.

The browser cases need no network. The image and authority services of the SZD edition are answered inside the test, and any other request outside the test server is aborted and recorded, which fails the case. Saving goes to a stand-in for the file handle whose disk is a byte array in the page, and a case compares the bytes handed to it. A case fails when the document index of the SZD edition is stale against its files.

`npm run size` measures the editor at growing document sizes with the SZD edition served and is a measurement, not a check.

## The fidelity chain

`fidelity.py` uses the standard library and lxml and shares no code with the editor (TC-FID-01). `test/fidelity/bind.mjs` opens each corpus file in Chromium through the address parameter `?doc=`, clicks save without an edit and records the bytes handed to the stubbed file handle and the text the editor holds. The selection rule, the feature matrix and the manifest stand in `tools/fidelity/CORPUS.md` and `manifest.json`, and the [public corpus](specification.md#public-corpus) states what the first corpus covers. Applying a raw change, which TC-FID-02 needs, is not bound yet.

## Adding a test

A correction closes with a regression test that failed before the correction, and its title names the promise to the user. A unit test goes under `test/unit/` when the logic runs without a page, which holds for every module free of the DOM. A browser case goes under `test/browser/` when the behaviour needs keys, focus, a worker or the save path, and it uses the server and the file handle stand-in of `harness.mjs`. A test cites the identifier of the requirement it checks. A test fixture shows that the code does what the test says and nothing about real data. In Firefox, the text insertion of Playwright drops the control character U+0001 before it reaches the page (observed 2026-09-05), so a case for a forbidden character sets the value and dispatches the input event there.

A package that changes where or when the editor writes is read by a reader with a fresh context before its commit ([plan](plan.md#how-a-work-package-proceeds)). Faults planted in a scratch copy show that a test can fail.

## Not checked today

- Browsers other than Chromium, and the download path in Firefox (TC-NFR-02). Runs of the former application with the same validation library found the first validation against TEI All several times slower in Firefox than in Chromium, on one Linux run of 2026-09-11 about 59 s against 10 s. The core ends a validation after 60 s, so a first validation in Firefox may be reported as not checked, and the time is to be measured there before the limit is fixed.
- That a page image is drawn. The cases of the facsimile pane assert the HTTP answers and the absence of a message, and neither shows that an image appears.
- Real file handles of the File System Access API and the origin private file system.
- Input methods on a real keyboard and a real pointer drag.
- A type check and a lint of `docs/core/`.
- The named checks of the mandatory check other than the fidelity comparison and the boundary of the core.

## Direction for the refactoring

The operator set on 2026-12-16 the direction in which the tests become more compact after version 0.2.0. Until then no case is removed.

- A quick run for every change, and the full run before a commit that changes the save path and before a release.
- One test per promise to the user instead of many per correction.
- The mandatory check keeps the checks of the [three proofs](project.md#completion-of-version-10) and of the fidelity of saving. The other checks become ordinary tests or move behind version 1.0.
- A test is removed only when another one fails for the same fault.
