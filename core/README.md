# Editor core, starting state

This folder holds the starting state of the editor core that the [adopted variant](../knowledge/variant-common-core.md) describes. Its code comes from the SZD editor of `DigitalHumanitiesCraft/szd-teiCrafter` at commit `2db102b`, imported with `git archive`, and the work packages of the [plan](../knowledge/plan.md#milestone-1-safe-starting-state) change it from there. It is not served on the public site. It is the starting state from which the product is formed, and it does not yet meet the [specification](../knowledge/specification.md#known-deviations-of-the-starting-state).

The import still contains the Stefan Zweig Digital edition: its configuration in `docs/js/source.js`, its action registry, its registers and its working set under `docs/data/`. Separating the edition into one folder is package C2.1 of the [plan](../knowledge/plan.md#milestone-2-edition-boundary-found-by-derivation).

## What was imported

- `docs/`, the static application with its vendored libraries, schemas and data
- `test/unit/`, the unit tests, and `test/browser-check.mjs` with `test/size-check.mjs`
- the Node tools under `tools/` that the tests and the document index need
- one reviewed letter under `evidence/` that a unit test reads
- the licence of the source repository

The trial-run sandbox, the offline return workflow and the remaining evidence of the SZD repository were left out, because they belong to that edition.

Comments and test metadata in the imported files refer to knowledge documents, plan steps and decision numbers without naming a repository, among them `knowledge/annotation.md`, `knowledge/testing.md`, `knowledge/data.md`, step `S4` of `knowledge/plan.md`, `NFR-05` and the identifiers `ADR-...`. These references mean the knowledge documents of szd-teiCrafter at commit `2db102b`, also where this repository holds a document of the same name.

## Checks

Run the unit tests in `test/` with `npm run unit` and the browser cases of the save path and of the edits with `npm run browser`. The cases need Playwright with Chromium, start a static server of their own and abort every request outside it. The older browser check needs a static server on `docs/`, network access to the image and authority services of the edition, and Playwright:

```
python -m http.server 8000 --bind 127.0.0.1 --directory core/docs
cd core/test && npm ci && node browser-check.mjs
```

The comparison of an unedited save with the bytes of the file (TC-FID-01) runs from the repository root with `python core/tools/fidelity/fidelity.py` and needs Python with lxml beside Playwright, see `tools/fidelity/README.md`.

A job of the repository workflow runs the unit tests and the browser cases on every push. On the import as taken, the browser check stopped at the first lookup in the authority service, in this folder and in the source repository alike, so the import did not cause it. The checks before that point passed, and the rest of the browser check has not been run on this folder.

Data under `docs/data/` and `evidence/` is byte-exact and exempt from line-ending conversion. Its provenance and licence are stated in `docs/data/NOTICE.md`, `docs/data/IMPORT.md` and `docs/data/register/NOTICE.md`.
