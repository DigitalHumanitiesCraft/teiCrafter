# Editor core

This folder holds the editor core of teiCrafter. An edition repository copies it unchanged and adapts the editor in `docs/edition/` and `docs/data/` beside it.

## Provenance

The code comes from the SZD editor of `DigitalHumanitiesCraft/szd-teiCrafter` at commit `2db102b`, imported with `git archive`. Comments and test metadata refer to knowledge documents, plan steps and decision numbers without naming a repository, among them `knowledge/annotation.md`, step `S4` of `knowledge/plan.md`, `NFR-05` and the identifiers `ADR-...`. These references mean the knowledge documents of szd-teiCrafter at that commit, also where this repository holds a document of the same name. The vendored libraries and the TEI schema carry their licences and notices in their folders under `vendor/` and `schemas/`.

## Checks

The checks run from the repository root after `npm ci`. `npm run unit` runs the unit tests and `npm run browser` the browser cases, which need Playwright with Chromium, start a static server of their own and need no network: the image service and the authority search of the edition are answered inside the test, and every other request outside the test server is aborted and recorded, which fails the case. `npm run fidelity` compares an unedited save with the bytes of the file (TC-FID-01) and needs Python with lxml, see `tools/fidelity/README.md`. `npm run size` is a measurement on documents larger than the working set and no check. A job of the repository workflow runs the unit tests, the browser cases and the comparison on every push.
