---
title: Derivation from the frozen application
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
status: archived
created: 2026-10-30
updated: 2026-12-16
language: en
related: [application-architecture, application-integration, application-plan]
---

# Derivation from the frozen application

This document describes how a project version was derived from the frozen application under `docs/`, which project-specific coupling its generic code still carries, and which questions of generalisation stay open for it. How an edition is set up on the editor core and the register of observed derivations stand in [derivation](../derivation.md).

## Forms of derivation

Two forms are described. Both registered cases have the standalone form. The fork form has no registered case.

### Fork with upstream merge

A Git fork can keep this repository as its `upstream` remote and explicitly merge changes from `upstream/main` after fetching them. The fork must reconcile and verify the resulting changes before using them. A commit to the base alone changes neither the fork nor its deployed application.

| Zone | Content | Merge behaviour |
| --- | --- | --- |
| Shell pages | `docs/index.html` and `docs/editor.html` | Reconcile changes to inherited pages, including script and stylesheet links |
| Project folder | `docs/js/projects/<id>/` with the entry file `index.js`, registration in `docs/js/projects/index.js`, and any stylesheet linked from `editor.html` or Schematron under `docs/schemas/` | The registry and shell are shared paths in the fork and base |
| Edition-only files | Editorial rules, fixtures and further components | Changes to files with no counterpart in the base do not require reconciliation with it |

[Architecture](application-architecture.md#project-workspaces) holds the module map and the workspace fields the registry reads.

### Standalone editor with one source configuration

The registered standalone editor has its own modules and one edition configuration. Reusing the validation runtime, TEI All or design lessons does not create a shared editor core or an upstream merge path. Findings that apply to the base can be recorded in the [journal](../journal.md#open) and checked against the base independently.

## Base coupling a derivation meets

The registry routes workspace code to the generic editor, but the generic code of the base still carries project-specific parts. This is the one list of that coupling.

| Location | Project | Kind | Effect on a derivation |
| --- | --- | --- | --- |
| `docs/editor.html` links `js/projects/wenzelsbibel/wenzels-workspace.css` | Wenzelsbibel | Shell page | A fork for another edition edits a shell page to drop or replace the link, which a later base change to that page turns into a conflict |
| `docs/js/projects/index.js` imports the Wenzelsbibel entry file | Wenzelsbibel | Registration list | The designed registration point. A fork edits it, so a derivation cannot avoid touching one base file |
| `docs/js/editor/editor-app.js`, `ZBZ_URL`, `ZBZ_IMAGE_BASE`, `ZBZ_SYNTH_URL`, `SZD_URL` and `BUILTIN_EXAMPLES` | ZBZ Jeanne Hersch, Stefan Zweig Digital | Built-in examples in the generic editor | Defined outside the workspace `examples` field. The [deployment contract](application-integration.md#browser-files-and-deployment) records which examples are public |
| `docs/js/editor/editor-app.js`, the `#szd-import=` deep link, and `docs/js/editor/document-facts.js`, the `szd-mapping` draft kind | Stefan Zweig Digital | Local mapping draft handoff into the generic editor | The SZD mapping view (`docs/szd-mapping.html`, `docs/js/szd-mapping*.js`) reaches the generic editor through code that names it |
| `docs/js/editor/project-profiles.js`, the built-in `zbz-hersch` profile | ZBZ Jeanne Hersch | Detection | Detected before registered workspace profiles |
| `docs/js/editor/inline-gnd.js` | ZBZ Jeanne Hersch | Interchange shape `inline-gnd` | Selected by the manifest's `interchange` field, written for the ZBZ pipeline |
| `test/e2e/project-transition-safety.spec.js` imports `createWenzelsRegistersDocument` and drives the Wenzelsbibel workspace control | Wenzelsbibel | Generic browser test | The generic browser tests do not run without the Wenzelsbibel project folder |

Comments in `tei-document.js`, `page-images.js`, `entity-index.js`, `edition.js`, `facsimile.js` and `project-manifest.js` name projects as examples. They carry no behaviour and are not coupling. The contract the standalone case points to, a derivation that adds a configuration and touches no base file, is not reached by the current registry, because the shell link and the registration list still require edits to base files.

## Integration traps

The traps that hold for any derivation stand in [derivation](../derivation.md#traps-a-derivation-meets). These belong to the frozen application.

- A project stylesheet added at runtime is refused. The build inlines a small stylesheet as a `data:` URL, which the editor's `style-src` policy blocks, so `editor.html` links it.
- A fork that replaces the inherited `knowledge/` folder with its own receives a modify/delete conflict whenever a merge touches a base knowledge file, and keeps the deletion.
- In the base, the browser scenarios run against the Vite build of `dist/`, while Pages serves `docs/` directly. Bundle tests do not verify direct serving ([integration](application-integration.md#browser-files-and-deployment)).

## Checks each derivation runs

The recorded checks in both cases compare opened and saved bytes outside deliberate edits. The standalone cases run their own unit tests and browser checks, and the SZD case included a CRLF round trip in its browser check. A base test does not verify either separate editor.

## Open questions for generalisation

Two cases support no rule on the following points. Each remains open until further cases or an operator decision settle it.

- Module library or forkable application. Whether the base should also expose importable generic modules remains open. Neither case establishes a shared runtime.
- Build-free or Vite. The registered forms used direct serving. The [deployment contract](application-integration.md#browser-files-and-deployment) distinguishes direct serving for the base from its Vite test bundle. No common build regime is decided.
- Save gate. The frozen application saves only valid output, both registered editors always save and show the state, and the core saves in every state ([variant](../project.md#fixed-decisions)). The question is settled for the core.
- Typing fidelity. Settled for the core by TC-FID-04 in the [specification](../specification.md#fidelity). Requirement F.5 in the [source-first specification](library-specification.md#source-fidelity) binds the paused library.
- Vendored bundles from `src/` in `docs/`. Whether the base's rule that the rebuild writes nothing into `docs/` admits a vendored bundle a derivation needs.
- A derivation that touches no base file. What the registry and the shell would have to offer so that a fork adds only a configuration, which the [coupling list](#base-coupling-a-derivation-meets) shows is not yet reached. For the core, TC-EDN-01 in the [specification](../specification.md#edition-contract) answers this question with one edition folder. For the frozen application it waits while that application stays unchanged.

## Sources of truth

| Aspect | Base | Wenzelsbibel standalone | SZD standalone |
| --- | --- | --- | --- |
| Derivation contract and case register | this document | `knowledge/architecture.md`, derivation model | `knowledge/plan.md`, milestone S6 |
| Workspace fields and module map | [architecture](application-architecture.md#project-workspaces) | `knowledge/architecture.md`, components | `knowledge/specification.md`, ADR-002 |
| Invariants of source fidelity | [specification](library-specification.md#source-fidelity) and the base's [specification at revision 6d720a6](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/6d720a632e5ad307e98d7eae536b3d7e8a981bbd/knowledge/specification.md) | `CLAUDE.md`, truth hierarchy | `knowledge/specification.md`, NFR-03 and ADR-004 |
| Departures | the case register above | `knowledge/integration.md` and `knowledge/editorial-guidelines.md` | `knowledge/specification.md`, ADR-001, ADR-007, ADR-008, ADR-011 |
