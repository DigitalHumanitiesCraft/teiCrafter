# Tests and validation

Run commands from the repository root. The tests here cover the frozen application under `docs/` and the paused library under `src/`. The editor core under `core/` has its own tests, described in [core/README.md](../core/README.md#checks) and [knowledge/testing.md](../knowledge/testing.md). The acceptance method and evidence limits of the frozen application belong to [its testing document](../knowledge/frozen/application-testing.md); browser gestures and operator observations belong to [acceptance/BROWSER-CHECKS.md](acceptance/BROWSER-CHECKS.md).

## Letter and page index

Start with a Git clone containing the handoff commit. Check out that commit in a fresh clone and compare `git rev-parse HEAD` with the supplied revision. A source ZIP omits the index used by the build. Use Node 24.13.0 and npm 11.6.2. No external edition, model account or API key is needed.

```bash
npm ci
npx playwright install chromium firefox
npm run test:e2e -- --grep "public letter and page index|filename mismatch|linked paragraph|broken companion|orphaned local|project folders expose" --workers=2
```

With the locked npm packages and browser binaries already cached, use `npm ci --offline --no-audit --no-fund` and skip browser installation. Leave port 4173 free. Playwright builds and serves the editor on localhost. Both desktop browsers must pass every selected case without retries or skips. This selection includes the simulated folder case in `safety.spec.js`, not the Chromium-only configured letter folder. Run the latter separately with `npx playwright test register-integrity --project=chromium --grep "configured letter folder"`. Its replaced picker and browser storage do not exercise native permissions.

The [browser test](e2e/register-integrity.spec.js) derives a page index in memory from the public letter. It adds a paragraph ID and a self-link to a copy. The index uses `next` to protect the paragraph. A destructive merge must fail without an undo step. A permitted merge must change only the expected boundaries. A broken self-link must stop the ZIP request. Undo must restore both XML payloads. After reopening, the paragraph must still be protected and a cross-page join must preserve the page break. The companion case checks Save, Download and Project package separately. Files merely present in the same folder are not attached. This is a derived index, not an independently edited multi-file edition.

The standalone case repeats Download after a failed package request. The [folder case](e2e/safety.spec.js) checks both refusal of a rename that would redirect a self-link and a successful first save after Undo. For relative XML bases and unsupported pointers, run `node test/proofs/project_output_controller_check.mjs` and `node test/proofs/structural_check.mjs`.

For the broader offline checks, activate a Python 3.12 environment with `lxml==5.4.0` and run `npm run verify`. The focused browser check does not require Python or replace the full editorial evaluation.

## Required checks

Use the Node/npm versions in [package.json](../package.json) and Python with lxml 5.4.0. Install dependencies and the pinned browsers:

```bash
npm ci
npx playwright install chromium firefox
npm run evaluate:editorial
```

`evaluate:editorial` is the reproducible completion gate used locally and in CI. It runs the offline checks and the complete browser suite with one worker, zero retries and explicit omission rules. Missing results, unexpected skips, flaky cases or changed captured inputs fail the run. It writes revision, toolchain, input fingerprints and structured results under `node_modules/.tmp/evaluation/`.

Set `WB_CODEX`, `WB_IMAGES` and `WB_PAGE_ROOT` to the permitted local sources, then run `npm run evaluate:editorial -- --real` for the real Wenzelsbibel path. `UFBAS_TEI` separately enables the whole-book source. `--editorial-only` narrows browser coverage and must be reported as such; `--repeat=2` repeats scenarios rather than retrying failures. The [completion report](../reports/editorial-completion-2026-09-11.md) records the executed full local and CI runs.

`verify` runs required Node proofs, the Python/lxml harness and its negative self-test, the curated JavaScript typecheck, Biome, the Vite build and the deployment-asset contract. It requires the exact Node/npm versions and working native compiler/build packages. The offline type proof never downloads a compiler or substitutes a global one.

`test:e2e` builds and serves the production artifact, then runs Chromium and Firefox with CSP, keyboard, recovery, schema, output and Axe scenarios. A failed interaction is a regression to investigate; a declared missing real-object fixture is a different evidence boundary. On constrained hosts, `npm run test:e2e -- --workers=1` runs the same cases sequentially.

## Focused and optional runs

Use `npm run test:szd-mapping` for the source-span, working-copy and page-draft contracts. These tests also run in `npm run verify`. The local real-source case requires the generated [SZD fixture](../docs/data/editor/szd-mapping-local/README.md); its absence is an explicit skip. Synthetic cases require no external source collection.

```bash
node test/run_all.mjs staged_input_check
node test/run_all.mjs persistence_coordinator_check
node test/harness/selftest.mjs
node test/harness/run.mjs
npm run verify:full-corpus
```

`node test/run_all.mjs` without a filter also includes optional corpus proofs. The SZD sweep needs the sibling Page-JSON corpus; an absent source directory can fail that broad local run. `npm run verify` explicitly excludes the SZD full sweep and port-parity gate. Do not describe a skipped or unavailable corpus as tested.

The real UFBAS browser case requires `UFBAS_TEI`; the Wenzelsbibel engine proof accepts `WB_CODEX`. The Wenzelsbibel workspace browser suite also accepts `WB_IMAGES` for the separate image-annotation file. These opt-in cases verify temporary changes and leave original files unchanged. Shell-specific examples are in [application testing](../knowledge/frozen/application-testing.md#running-the-gates).

The image model proof uses `WB_IMAGES` for its optional real-source extension. The PAGE import proof uses `WB_PAGE_ROOT` for the local Exodus_4 export folder containing `mets.xml` and `page/0001_00000145.xml`. Both proofs always run their committed synthetic assertions; supplying a real path also requires that source to exist.

## Source-first library

The paused source-first library under `src/` has its own Node tests and strict type check. They run independently of `verify` and appear as separate steps in the checks workflow.

```bash
npm run test:src
npm run typecheck:src
```

`test:src` runs `node --test "test/core/*.test.mjs" "test/editor/*.test.mjs" "test/validate/*.test.mjs"`, and Node 22 needs the quoted glob form. `npm run check:biome` lints `src/` together with the legacy paths.

## Fidelity harness

The offline harness compares a candidate with a reference. Its levels are text fidelity (L1), structural invariants (L3), and formal schema evidence (L2). Schema diagnostics may be compared before and after an intentional edit when a reference is not valid under the comparison schema. This comparative harness is separate from the browser's mandatory output schema gate.

```bash
python test/harness/validate.py --input reference.xml --candidate candidate.xml --manifest manifest.json --rng docs/schemas/tei-p5-4.11.0/tei_all.rng
```

The negative self-test deliberately corrupts fixtures so that an ineffective validator cannot silently pass. The synthetic run reports each level separately.

## Layout

| Path | Responsibility |
| --- | --- |
| [proofs/](proofs/) | Node contracts for XML, reading, mutation, input ownership, persistence, schemas and integration. |
| [e2e/](e2e/) | Built-browser workflows; app, safety and persistence scenarios. |
| [core/](core/) | Node tests for `src/core/` of the paused library, not the editor core under `../core/`. |
| [editor/](editor/) | Node tests for the CodeMirror configuration in `src/editor/`. |
| [validate/](validate/) | Node tests for the schema worker client and libxml2-wasm runtime in `src/validate/`. |
| [fixtures-synthetic/](fixtures-synthetic/) | Committed original synthetic TEI, schema and source-profile fixtures. |
| `fixtures/` | Ignored rights-local source material. |
| [harness/](harness/) | Node orchestration and Python/lxml validation. |
| [generators/](generators/) | Reproducible synthetic data and local corpus extraction. |
| [tools/](tools/) | Helper scripts that build local test fixtures, such as the SZD mapping fixture. |
| `reports/` | Ignored generated harness output. |
| [../reports/](../reports/) | Maintained dated project assessments and implementation evidence. |

## Local Wenzelsbibel extraction

The real codex and extracted slices remain outside tracked fixtures. With a permitted local copy:

```bash
python test/generators/extract_folio.py --codex /path/to/codex-2759.xml --surfaces 1 5 40 --name codex-selected-surfaces --out test/fixtures/wb/
```

Point the harness at the extracted references and explicitly pass the vendored `--rng` path shown above; the legacy extractor manifest may name a local schema path. Its rights guard rejects tracked ONB-derived input. Use committed synthetic twins for reproducible public tests.
