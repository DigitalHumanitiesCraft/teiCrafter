---
title: "Integration: derived project versions"
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Integration
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/integration
status: complete
created: 2026-10-30
updated: 2026-12-12
language: en
topics: ["[[TEI XML]]", "[[Promptotyping]]"]
related: [integration, architecture, specification, plan, wenzelsbibel, journal]
---

# Derived project versions

An edition can [use the generic application with its existing manifest](../README.md#open-an-edition-project). A derivation is a separate editor for one edition. The forms and common properties below describe the registered cases and establish no requirement to fork, share modules or migrate. Verify reference checks and save behaviour in each editor independently.

## Overview

```text
teiCrafter base
  docs/  published application and derivable base
  src/   separate source-first core, rebuild paused

Code adaptations of docs/
     |                                   |
     | explicit upstream merges          | reuse of assets and design lessons
     v                                   v
wenzelsbibel-teiCrafter              szd-teiCrafter
fork with upstream merge             standalone editor, one source configuration
     |                                   |
     +---- findings as items in ## Open of this repository's knowledge/journal.md ----> base
```

## Forms of derivation

Two forms are observed. Each is described by its case in the [register](#case-register).

### Fork with upstream merge

A Git fork can keep this repository as its `upstream` remote and explicitly merge changes from `upstream/main` after fetching them. The fork must reconcile and verify the resulting changes before using them. A commit to the base alone changes neither the fork nor its deployed application.

| Zone | Content | Merge behaviour |
| --- | --- | --- |
| Shell pages | `docs/index.html` and `docs/editor.html` | Reconcile changes to inherited pages, including script and stylesheet links |
| Project folder | `docs/js/projects/<id>/` with the entry file `index.js`, registration in `docs/js/projects/index.js`, and any stylesheet linked from `editor.html` or Schematron under `docs/schemas/` | The registry and shell are shared paths in the fork and base |
| Edition-only files | Editorial rules, fixtures and further components | Changes to files with no counterpart in the base do not require reconciliation with it |

[Architecture](architecture.md#project-workspaces) holds the module map and the workspace fields the registry reads.

### Standalone editor with one source configuration

The registered standalone editor has its own modules and one edition configuration. Reusing the validation runtime, TEI All or design lessons does not create a shared editor core or an upstream merge path. Findings that apply to the base can be recorded in the [journal](journal.md#open) and checked against the base independently.

## Invariants both cases hold

These properties describe the two registered cases.

- The raw XML string is canonical, and saving keeps every byte outside deliberate edits, including the line endings of the opened file ([specification](specification.md#source-fidelity)).
- Text leaves a CodeMirror editor through `state.sliceDoc()` and never through `doc.toString()`, wherever a derivation edits through CodeMirror ([architecture](architecture.md#source-first-core-under-src)).
- The editor runs in the browser without a backend, without a runtime CDN and without an API key in the client. Network calls go to the image service of the opened document and, on the user's request, to authority or model services.
- Schema validation runs locally with libxml2-wasm against the pinned TEI P5 4.11.0 TEI All RelaxNG of the base.
- Edition specifics stay out of the generic modules. In the fork they live in the project folder behind the workspace registry, in the standalone editor in the source configuration.
- Research data whose licence does not permit redistribution stays out of the repository.
- A generic finding goes to the base as a handoff item, and a generic mechanism is built in the base.

The save gate, the build regime and the interface language are not invariants, because the two cases differ on them (see the [register](#case-register) and the [open questions](#open-questions-for-generalisation)).

## Base coupling a derivation meets

The registry routes workspace code to the generic editor, but the generic code of the base still carries project-specific parts. This is the one list of that coupling.

| Location | Project | Kind | Effect on a derivation |
| --- | --- | --- | --- |
| `docs/editor.html` links `js/projects/wenzelsbibel/wenzels-workspace.css` | Wenzelsbibel | Shell page | A fork for another edition edits a shell page to drop or replace the link, which a later base change to that page turns into a conflict |
| `docs/js/projects/index.js` imports the Wenzelsbibel entry file | Wenzelsbibel | Registration list | The designed registration point. A fork edits it, so a derivation cannot avoid touching one base file |
| `docs/js/editor/editor-app.js`, `ZBZ_URL`, `ZBZ_IMAGE_BASE`, `ZBZ_SYNTH_URL`, `SZD_URL` and `BUILTIN_EXAMPLES` | ZBZ Jeanne Hersch, Stefan Zweig Digital | Built-in examples in the generic editor | Defined outside the workspace `examples` field. The [deployment contract](integration.md#browser-files-and-deployment) records which examples are public |
| `docs/js/editor/editor-app.js`, the `#szd-import=` deep link, and `docs/js/editor/document-facts.js`, the `szd-mapping` draft kind | Stefan Zweig Digital | Local mapping draft handoff into the generic editor | The SZD mapping view (`docs/szd-mapping.html`, `docs/js/szd-mapping*.js`) reaches the generic editor through code that names it |
| `docs/js/editor/project-profiles.js`, the built-in `zbz-hersch` profile | ZBZ Jeanne Hersch | Detection | Detected before registered workspace profiles |
| `docs/js/editor/inline-gnd.js` | ZBZ Jeanne Hersch | Interchange shape `inline-gnd` | Selected by the manifest's `interchange` field, written for the ZBZ pipeline |
| `test/e2e/project-transition-safety.spec.js` imports `createWenzelsRegistersDocument` and drives the Wenzelsbibel workspace control | Wenzelsbibel | Generic browser test | The generic browser tests do not run without the Wenzelsbibel project folder |

Comments in `tei-document.js`, `page-images.js`, `entity-index.js`, `edition.js`, `facsimile.js` and `project-manifest.js` name projects as examples. They carry no behaviour and are not coupling. The contract the standalone case points to, a derivation that adds a configuration and touches no base file, is not reached by the current registry, because the shell link and the registration list still require edits to base files.

## Integration traps

- A project stylesheet added at runtime is refused. The build inlines a small stylesheet as a `data:` URL, which the editor's `style-src` policy blocks, so `editor.html` links it.
- A fork that replaces the inherited `knowledge/` folder with its own receives a modify/delete conflict whenever a merge touches a base knowledge file, and keeps the deletion.
- CodeMirror counts a CRLF as one position and `doc.toString()` joins lines with LF, so offsets and saved text pass through the line-separator translation ([architecture](architecture.md#source-first-core-under-src)).
- Git text normalisation of research data rewrites a partner's CRLF file on commit although nobody edited it. The standalone case exempts its data from line-ending conversion.
- CodeMirror's base styles sit outside the cascade layers, so editor colours belong in an `EditorView.theme` on the design tokens ([design](design.md#visual-identity-and-tokens)).
- A debounced check that fires after a save can overwrite the save confirmation, so saving runs the pending check first ([testing](testing.md#state-transition-regressions)).
- In the base, the browser scenarios run against the Vite build of `dist/`, while Pages serves `docs/` directly. Bundle tests do not verify direct serving ([integration](integration.md#browser-files-and-deployment)).
- A surname-only GND query ranks the intended person low, so a project person register comes first where one exists ([integration](integration.md)).

## Checks each derivation runs

The recorded checks in both cases compare opened and saved bytes outside deliberate edits. The fork used the inherited base gate and a fork-specific check. The standalone case included a CRLF round trip in its browser check. A base test does not verify either separate editor.

## Case register

The start page's gallery Editions built on teiCrafter renders `docs/data/derivations.json`. Its `caseAnchor` fields identify headings in this document. The [derivations proof](../test/proofs/derivations_check.mjs) checks those anchors and the local targets of configured launch links and licence notices. The entries record the forms observed when the cases were registered, not their current repository or deployment state.

### Wenzelsbibel, fork

- Origin: the Wenzelsbibel case began as a Git fork of this repository. The registered form describes its starting point and does not establish a current dependency on this base.
- Taken over: the whole repository, including the generic editor, the workspace registry, the manifest contract, the schema runtime, the design tokens, `src/`, the pipeline and the build and test configuration. Base knowledge is read in the base and not copied.
- Own zones: its knowledge base in place of the base's, the editorial layer with the project Schematron, the vocabulary and fixtures, the content of `docs/js/projects/wenzelsbibel/`, a wireframe, the flow-view spike `prototypes/d-flow/`, and its own check script, Playwright configuration and workflow.
- Departures from the base: German interface labels; model proposals permanently off through the workspace flag `modelFeatures: false`; register links set inline on the words, proposed to the edition team as `rs[@type][@ref]`, instead of stand-off spans ([Wenzelsbibel](wenzelsbibel.md)); publication of `docs/` from `main:/docs` without the base's build. The schema-gated save is kept, and the fork names it among the base invariants it inherits.
- Why: the edition team decides the data model and acceptance for its edition. The merge workflow was intended to keep generic fixes in the base and edition-specific encodings in the fork.
- The [coupling list](#base-coupling-a-derivation-meets) records the base paths relevant to this fork form. The [paused rebuild](plan.md#rebuild-phase) supplies no migration or bundle for the application.
- Source of truth: its `knowledge/architecture.md` (derivation model and zones) and `knowledge/integration.md` (exchange with the base).

### teiCrafter SZD, standalone editor

- Origin: a standalone editor for a freely licensed Stefan Zweig Digital letter. The base gallery describes the case without a launch link. See the [publication decision](plan.md#operator-decisions-from-the-workshop-audit).
- Taken over: libxml2-wasm 0.7.1 and the TEI P5 4.11.0 `tei_all.rng`, byte-identical to the base's copy; CodeMirror 6, bundled once with esbuild into a vendored module; OpenSeadragon; the byte-fidelity rule and the lessons on `sliceDoc`, editor theming and the pending check before save. No module of `docs/js/editor/` or `src/` is copied. Its modules for editor, TEI facts, IIIF resolution, viewer, validation, split, person register and GND search are its own, and `js/source.js` holds the IIIF manifest rule, the element suggestions, the HTR marker actions and the person index with its reference forms (ADR-002, ADR-003).
- Recorded departures from the base: the standalone editor allowed saving independently of schema validity (ADR-008), used auto-closing tags and ran validation on the main thread. It was served without a build step (ADR-001). Its interface was German, and the editor and research data were kept together in Git (ADR-004). Its register linked persons to the Stefan Zweig Digital person index with the GND as fallback (ADR-007).
- Why: project partners should run and host the editor without a toolchain; interrupted work belongs in the repository, where Git keeps it, and visibility rather than a gate keeps unfinished and finished files apart (operator, 2026-10-30); one source configuration per edition is meant to let another edition derive its editor by replacing one file (ADR-002, ADR-009).
- Observations: the edition specifics, including the person index added later, stayed confined to the source configuration through the operator's review rounds of 2026-10-30. The case shows that a useful edition editor can be built from a small set of modules without the base's projection and workspace clusters. A further editor, `hersch-teiCrafter` for the Jeanne Hersch writings of the Zentralbibliothek Zürich, derives from this standalone editor rather than from the base and replaces its source configuration; it is local, without a remote, and its data stay outside the repository for rights reasons. It is not registered as a separate case, because it repeats the standalone form.
- Source of truth: its `knowledge/specification.md`, ADR-001 to ADR-011, and its `knowledge/plan.md`, milestone S6 and the open decisions.

## Open questions for generalisation

Two cases support no rule on the following points. Each remains open until further cases or an operator decision settle it.

- Module library or forkable application. Whether the base should also expose importable generic modules remains open. Neither case establishes a shared runtime.
- Build-free or Vite. The registered forms used direct serving. The [deployment contract](integration.md#browser-files-and-deployment) distinguishes direct serving for the base from its Vite test bundle. No common build regime is decided.
- Save gate. The base's legacy application and the fork save only valid output, the standalone case always saves and shows the state, and the [specification](specification.md#open-decision-on-save) keeps the question open for the source-first editor. Whether the gate is a base invariant or a derivation choice is open.
- Typing fidelity. Whether auto-closing tags are acceptable in a derivation. Requirement F.5 in the [source-first specification](specification.md#source-fidelity) applies to the separate core.
- Vendored bundles from `src/` in `docs/`. Whether the base's rule that the rebuild writes nothing into `docs/` admits a vendored bundle a derivation needs.
- A derivation that touches no base file. What the registry and the shell would have to offer so that a fork adds only a configuration, which the [coupling list](#base-coupling-a-derivation-meets) shows is not yet reached.

## Sources of truth

| Aspect | Base | Wenzelsbibel fork | SZD standalone |
| --- | --- | --- | --- |
| Derivation contract and case register | this document | `knowledge/architecture.md`, derivation model | `knowledge/plan.md`, milestone S6 |
| Workspace fields and module map | [architecture](architecture.md#project-workspaces) | `knowledge/architecture.md`, components | `knowledge/specification.md`, ADR-002 |
| Invariants of source fidelity | [specification](specification.md#source-fidelity) and the base's [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md) | `CLAUDE.md`, truth hierarchy | `knowledge/specification.md`, NFR-03 and ADR-004 |
| Departures | the case register above | `knowledge/integration.md` and `knowledge/editorial-guidelines.md` | `knowledge/specification.md`, ADR-001, ADR-007, ADR-008, ADR-011 |
