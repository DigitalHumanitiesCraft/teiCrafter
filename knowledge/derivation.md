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
updated: 2026-12-16
language: en
topics: ["[[TEI XML]]", "[[Promptotyping]]"]
related: [integration, architecture, specification, plan, wenzelsbibel, journal]
---

# Derived project versions

This document registers the edition editors outside this repository and the coupling of the frozen application under `docs/`. The editor core under `core/` is formed from the SZD editor registered below ([variant](variant-common-core.md)). This repository holds the knowledge about the software and the code of the editor core, from which the tool of an edition is derived. The editions are tools of their own in repositories of their own, and no edition runs in this repository. The Wenzelsbibel editor stays a separate product.

An edition can [use the generic application with its existing manifest](../README.md#open-an-edition-project). A derivation is a separate editor for one edition. The forms and common properties below describe the registered cases and establish no requirement to fork, share modules or migrate. Verify reference checks and save behaviour in each editor independently.

## Overview

```text
teiCrafter
  core/  editor core, the product, formed from szd-teiCrafter
  docs/  frozen published application
  src/   paused source-first library

Separate editors, each in a repository of its own
     |
     | reuse of assets and design lessons, no shared Git history
     v
szd-teiCrafter                       standalone editor, one source configuration
     |
     | copies of the editor at a named commit
     +--> wenzelsbibel-teiCrafter    standalone editor, own configuration and modules
     +--> hersch-teiCrafter          standalone editor, local

Findings reach the core as items in ## Open of this repository's knowledge/journal.md.
```

## Forms of derivation

Two forms are described. Both registered cases have the standalone form. The fork form has no registered case.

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
- Text leaves a CodeMirror editor through `state.sliceDoc()` and never through `doc.toString()`, wherever a derivation edits through CodeMirror ([architecture](architecture.md#source-first-library-under-src)).
- The editor runs in the browser without a backend, without a runtime CDN and without an API key in the client. Network calls go to the image service of the opened document and, on the user's request, to authority or model services.
- Schema validation runs locally with libxml2-wasm against the pinned TEI P5 4.11.0 TEI All RelaxNG of the base.
- Edition specifics stay out of the generic modules. In the fork they live in the project folder behind the workspace registry, in the standalone editor in the source configuration.
- Research data whose licence does not permit redistribution stays out of the repository.
- A generic finding goes to this repository as an item in the journal's `## Open`, and a generic mechanism is built in the core under `core/`.

The save gate, the build regime and the interface language are not invariants. Both registered cases save in every state, run without a build step and use a German interface. The frozen application under `docs/` differs from them on all three, and the core follows them on the save gate and the build regime but uses English labels ([variant](variant-common-core.md#decisions)) (see the [register](#case-register) and the [open questions](#open-questions-for-generalisation)).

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
- CodeMirror counts a CRLF as one position and `doc.toString()` joins lines with LF, so offsets and saved text pass through the line-separator translation ([architecture](architecture.md#source-first-library-under-src)).
- Git text normalisation of research data rewrites a partner's CRLF file on commit although nobody edited it. The standalone case exempts its data from line-ending conversion.
- CodeMirror's base styles sit outside the cascade layers, so editor colours belong in an `EditorView.theme` on the design tokens ([design](design.md#visual-identity-and-tokens)).
- A debounced check that fires after a save can overwrite the save confirmation, so saving runs the pending check first ([testing](testing.md#state-transition-regressions)).
- In the base, the browser scenarios run against the Vite build of `dist/`, while Pages serves `docs/` directly. Bundle tests do not verify direct serving ([integration](integration.md#browser-files-and-deployment)).
- A surname-only GND query ranks the intended person low, so a project person register comes first where one exists ([integration](integration.md)).

## Checks each derivation runs

The recorded checks in both cases compare opened and saved bytes outside deliberate edits. The standalone cases run their own unit tests and browser checks, and the SZD case included a CRLF round trip in its browser check. A base test does not verify either separate editor.

## Case register

The start page's gallery Editions built on teiCrafter renders `docs/data/derivations.json`. Its `caseAnchor` fields identify headings in this document. The [derivations proof](../test/proofs/derivations_check.mjs) checks those anchors and the local targets of configured launch links and licence notices. The entries record the forms observed when the cases were registered, not their current repository or deployment state.

### Wenzelsbibel, standalone editor

- Origin: the Wenzelsbibel editor began as a Git fork of this repository. Since 2026-11-06 its repository starts from a copy of the szd-teiCrafter editor at a named commit and shares no Git history with this base. The history of the former fork was not carried over.
- Taken over from the SZD editor: the static application without a build step, the CodeMirror source and text views, byte-exact saving into the clone, background validation, the working state in `revisionDesc` and the facsimile viewer. From this base it uses the pinned TEI All and the vendored validation runtime.
- Own zones: its knowledge base, its source configuration and action register, the word model of the codex, book files with companion documents, the project Schematron with an editing and a review phase, and its edition data, which stay private.
- Departures from the base: German interface labels, no model proposals, register links set inline on the words, and saving in every state with the check results shown in the working state. The workspace under `docs/js/projects/wenzelsbibel/` in this base is not used by that editor.
- Why: the edition team decides the data model and acceptance for its edition and can change a static application with a text editor. A core shared with the SZD editor is not maintained, so generalisations made there do not reach the SZD editor or this base by themselves.
- Source of truth: its `knowledge/specification.md` (decision Core from szd-teiCrafter) and `knowledge/integration.md`.

### teiCrafter SZD, standalone editor

- Origin: a standalone editor for a freely licensed Stefan Zweig Digital letter, in a public repository with its own published site. The base gallery describes the case without a launch link, because the gallery links only pages of this site. The page of the core will link to it as its first listed edition ([variant](variant-common-core.md#public-page)). See the [publication decision](plan-frozen-application.md#operator-decisions-from-the-workshop-audit).
- Taken over: libxml2-wasm 0.7.1 and the TEI P5 4.11.0 `tei_all.rng`, byte-identical to the base's copy; CodeMirror 6, bundled once with esbuild into a vendored module; OpenSeadragon; the byte-fidelity rule and the lessons on `sliceDoc`, editor theming and the pending check before save. No module of `docs/js/editor/` or `src/` is copied. Its modules for editor, TEI facts, IIIF resolution, viewer, validation, split, person register and GND search are its own, and `js/source.js` holds the IIIF manifest rule, the element suggestions, the HTR marker actions and the person index with its reference forms (ADR-002, ADR-003).
- Recorded departures from the base: the standalone editor allowed saving independently of schema validity (ADR-008), used auto-closing tags and ran validation on the main thread. It was served without a build step (ADR-001). Its interface was German, and the editor and research data were kept together in Git (ADR-004). Its register linked persons to the Stefan Zweig Digital person index with the GND as fallback (ADR-007).
- Why: project partners should run and host the editor without a toolchain; interrupted work belongs in the repository, where Git keeps it, and visibility rather than a gate keeps unfinished and finished files apart (operator, 2026-10-30); one source configuration per edition is meant to let another edition derive its editor by replacing one file (ADR-002, ADR-009).
- Observations: the edition specifics, including the person index added later, stayed confined to the source configuration through the operator's review rounds of 2026-10-30. The case shows that a useful edition editor can be built from a small set of modules without the base's projection and workspace clusters. A further editor, `hersch-teiCrafter` for the Jeanne Hersch writings of the Zentralbibliothek Zürich, derives from this standalone editor rather than from the base and changed several of its modules beside the source configuration ([variant](variant-common-core.md#the-adaptation-contract)). It is local, without a remote, and its data stay outside the repository for rights reasons. It is not registered as a separate case, because it repeats the standalone form.
- Source of truth: its `knowledge/specification.md`, ADR-001 to ADR-011, and its `knowledge/plan.md`, milestone S6 and the open decisions.

## Open questions for generalisation

Two cases support no rule on the following points. Each remains open until further cases or an operator decision settle it.

- Module library or forkable application. Whether the base should also expose importable generic modules remains open. Neither case establishes a shared runtime.
- Build-free or Vite. The registered forms used direct serving. The [deployment contract](integration.md#browser-files-and-deployment) distinguishes direct serving for the base from its Vite test bundle. No common build regime is decided.
- Save gate. The frozen application saves only valid output, both registered editors always save and show the state, and the core saves in every state ([variant](variant-common-core.md#decisions)). The question is settled for the core.
- Typing fidelity. Settled for the core by TC-FID-04 in the [specification](specification.md#fidelity). Requirement F.5 in the [source-first specification](specification.md#source-fidelity) binds the paused library.
- Vendored bundles from `src/` in `docs/`. Whether the base's rule that the rebuild writes nothing into `docs/` admits a vendored bundle a derivation needs.
- A derivation that touches no base file. What the registry and the shell would have to offer so that a fork adds only a configuration, which the [coupling list](#base-coupling-a-derivation-meets) shows is not yet reached. For the core, TC-EDN-01 in the [specification](specification.md#edition-contract) answers this question with one edition folder. For the frozen application it waits while that application stays unchanged.

## Sources of truth

| Aspect | Base | Wenzelsbibel standalone | SZD standalone |
| --- | --- | --- | --- |
| Derivation contract and case register | this document | `knowledge/architecture.md`, derivation model | `knowledge/plan.md`, milestone S6 |
| Workspace fields and module map | [architecture](architecture.md#project-workspaces) | `knowledge/architecture.md`, components | `knowledge/specification.md`, ADR-002 |
| Invariants of source fidelity | [specification](specification.md#source-fidelity) and the base's [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md) | `CLAUDE.md`, truth hierarchy | `knowledge/specification.md`, NFR-03 and ADR-004 |
| Departures | the case register above | `knowledge/integration.md` and `knowledge/editorial-guidelines.md` | `knowledge/specification.md`, ADR-001, ADR-007, ADR-008, ADR-011 |
