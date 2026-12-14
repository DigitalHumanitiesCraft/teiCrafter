# Editor core, starting state

This folder holds the starting state of the editor core that the [adopted variant](../knowledge/variant-common-core.md) describes. It is an unchanged import of the SZD editor from `DigitalHumanitiesCraft/szd-teiCrafter` at commit `2db102b`, taken with `git archive`. It is not served on the public site. It is the starting state from which the product is formed, and it does not yet meet the [specification](../knowledge/specification.md#known-deviations-of-the-starting-state).

The import still contains the Stefan Zweig Digital edition: its configuration in `docs/js/source.js`, its action registry, its registers and its working set under `docs/data/`. Separating the edition into one folder is the next step of the work.

## What was imported

- `docs/`, the static application with its vendored libraries, schemas and data
- `test/unit/`, the unit tests, and `test/browser-check.mjs` with `test/size-check.mjs`
- the Node tools under `tools/` that the tests and the document index need
- one reviewed letter under `evidence/` that a unit test reads
- the licence of the source repository

The trial-run sandbox, the offline return workflow and the remaining evidence of the SZD repository were left out, because they belong to that edition.

## Checks

Run the unit tests in `test/` with `npm run unit`. The browser check needs a static server on `docs/`, network access to the image and authority services of the edition, and Playwright:

```
python -m http.server 8000 --bind 127.0.0.1 --directory core/docs
cd core/test && npm ci && node browser-check.mjs
```

On 2026-12-14 the unit tests passed here. The browser check stopped at the first lookup in the authority service, in this folder and in the source repository alike, so the import did not cause it. The checks before that point passed, and the rest of the browser check has not been run on this folder.

Data under `docs/data/` and `evidence/` is byte-exact and exempt from line-ending conversion. Its provenance and licence are stated in `docs/data/NOTICE.md`, `docs/data/IMPORT.md` and `docs/data/register/NOTICE.md`.
