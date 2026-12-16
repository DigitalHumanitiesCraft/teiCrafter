# Editor core

This folder holds the editor core of teiCrafter. An edition repository copies it unchanged and adapts the editor only in `docs/edition/` and `docs/data/` beside it. `js/boot.js` loads `edition/edition.js`, checks its slots against `edition.schema.json` and names every problem with its slot before the editor starts. A slot the edition leaves out switches its feature off.

`VERSION.json` names the version of the core. `MANIFEST.sha256` lists the SHA-256 of every other file of this folder, so a copy can be compared with the version it claims by `node tools/core-manifest.mjs DIR` from a clone of the teiCrafter repository. After a change to the core, `node tools/core-manifest.mjs --write` renews the list.

An edition repository never changes this folder. It takes over a newer version by replacing the folder as a whole and checking it against its list. A need its edition folder cannot express is reported to the teiCrafter repository, https://github.com/DigitalHumanitiesCraft/teiCrafter, whose `guide.md` describes how an edition is built and whose `CHANGELOG.md` marks the changes of the edition contract apart from the others.

## Provenance

The code was imported with `git archive` from the editor of the first edition built on it, at commit `2db102b`, which `knowledge/derivation.md` of the teiCrafter repository names together with the repository it lies in. Comments refer to knowledge documents, plan steps and decision numbers of that editor without naming its repository, among them `knowledge/annotation.md`, step `S4` of `knowledge/plan.md`, `NFR-05` and the identifiers `ADR-...`. These references mean its knowledge documents at that commit, also where the teiCrafter repository holds a document of the same name. The vendored libraries and the TEI schema carry their licences and notices in their folders under `vendor/` and `schemas/`.

## Checks

The checks run from the root of the teiCrafter repository after `npm ci`. `npm run unit` runs the unit tests and `npm run browser` the browser cases, which need Playwright with Chromium and serve this folder with a test edition of `test/editions/`. They need no network: the image service and the authority search of the edition are answered inside the test, and every other request outside the test server is aborted and recorded, which fails the case. `npm run fidelity` compares an unedited save with the bytes of the file (TC-FID-01) and needs Python with lxml, see `tools/fidelity/README.md`. `npm run unit` also fails when a file of this folder differs from `MANIFEST.sha256`, when a module other than `js/boot.js` imports the edition, or when a file names an edition or its services, which `tools/check-structure.mjs` checks. `npm run size` is a measurement on documents larger than the working set and no check. `node test/serve.mjs --edition DIR` serves this folder with the edition in `DIR` for a look in the browser, by default with the edition under `docs/`.
