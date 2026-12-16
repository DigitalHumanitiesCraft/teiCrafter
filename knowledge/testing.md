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
updated: 2026-12-16
language: en
topics: ["[[Software Testing]]", "[[TEI XML]]"]
related: [specification, architecture, plan, journal]
---

# teiCrafter Testing

This document describes the checks of the editor core as they run today. The target, one command that runs the named checks of the [mandatory check](specification.md#mandatory-check), is built by package C2.8, and the refactoring of the tests by package C2.12 of the [plan](plan.md#milestone-2-edition-boundary-found-by-derivation).

## What runs today

The checks live in `core/test/` with their own pinned dependencies (`core/test/package.json`, Playwright for Chromium) and in `core/tools/fidelity/`. The job `core` of `.github/workflows/checks.yml` runs them on every push in this order.

| Step | Command in `core/test/` | What it shows |
| --- | --- | --- |
| Unit tests | `npm run unit` | `node:test` cases under `unit/` for the scanner and its callers, escaping, the save path, the working state, actions and the registry, proposals, the text view, the line comparison and the document index, well-formedness through libxml2 and the worker client |
| Browser cases | `npm run browser` | Named cases under `browser/` that drive the editor with real keys in Chromium against a static server of their own, among them opening, saving in place and by download, data safety, edits, the text view, state and acceptance, review and the registry, markers and conflicts, limits, the document list and the toolbar |
| Fidelity comparison | `npm run fidelity` | `core/tools/fidelity/fidelity.py` compares the bytes of an unedited save with the file over the corpus, and its own unit tests run beside it |
| Planted normalisations | `fidelity.py --plant <kind>` | The comparison fails on normalised line endings, a resolved character reference, a rewritten empty element and a removed byte order mark |

`npm run check` runs unit tests, browser cases and the fidelity comparison together. `npm run size` measures the editor at growing document sizes with a server running and is no step of the workflow.

The browser cases need no network. The image and authority services of the SZD edition are answered inside the test, and any other request outside the test server is aborted. A browser case fails when `data/index.json` is stale against the files.

## The fidelity chain

`fidelity.py` uses the standard library and lxml and shares no code with the editor (TC-FID-01). `core/test/fidelity/bind.mjs` opens each corpus file in Chromium through the address parameter `?doc=`, clicks save without an edit and records the bytes handed to a stubbed file handle and the text the editor holds. The selection rule, the feature matrix and the manifest stand in `core/tools/fidelity/CORPUS.md` and `manifest.json`, and the [public corpus](specification.md#public-corpus) states what the first corpus covers. The save reaches a stand-in for the file handle, and applying a raw change (TC-FID-02) is not bound yet ([architecture](architecture.md#checks)).

## Regression tests and fresh readers

A correction closes with a regression test that failed before the correction. A package that changes where or when the editor writes is read by a reader with a fresh context before its commit, because in every such package so far the tests of the builder passed while that reader found faults ([plan](plan.md#how-a-work-package-proceeds)). Faults planted in a scratch copy show that a test can fail. The [journal](journal.md) records per package what the readers found and what was not checked.

## Not checked today

- Browsers other than Chromium, and the download path in Firefox (TC-NFR-02).
- Real file handles of the File System Access API and the origin private file system (`fidelity-handles`).
- Input methods on a real keyboard and a real pointer drag.
- A type check and a lint of `core/`. The type check and lint scripts of the repository read the frozen application and the paused library.
- The named checks of the mandatory check other than the fidelity comparison.

## Direction for the refactoring

The maintainer set on 2026-12-16 the direction in which the tests become more compact. It is not implemented.

- A quick run for every change, and the full run before a commit that changes the save path and before a release.
- One test per promise to the user instead of many per correction.
- The mandatory check keeps the checks that prove the [three proofs](project.md#completion-of-version-10) and the fidelity of saving. The other checks become ordinary tests or move behind version 1.0.
- A test is removed only when another one fails for the same fault.

The refactoring follows package C2.1, which settles the modules the tests address.
