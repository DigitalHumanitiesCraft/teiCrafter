---
title: teiCrafter Knowledge Base Index
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Index
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/index
status: complete
created: 2026-05-27
updated: 2026-12-16
language: en
version: "0.23"
topics: ["[[TEI XML]]", "[[Knowledge Base]]", "[[Promptotyping]]"]
related: [project, data, specification, architecture, design, views, plan, plan-frozen-application, variant-common-core, journal, journal-archive, testing, integration, derivation, converter-reference, worked-examples, wenzelsbibel]
---

# teiCrafter Knowledge Base

This repository holds the knowledge about an editor core for digital editions and the code of that core, from which the tool of an edition is derived in a repository of its own. The [specification](specification.md) states the requirements of the core and the mandatory check, the [architecture](architecture.md) its layout, library layer, save path, edition contract and trust boundaries, and the [plan](plan.md#milestones-of-version-10) the work in three milestones. The [variant](variant-common-core.md) keeps the goal, the completion criteria, the reasons and the decisions.

Two earlier states remain in the repository, and each document that describes one says so in its first sentence. The application under `docs/` stays published until version 1.0 of the core replaces it at the public address. It is a client-side, byte-faithful TEI editor that derives an editing surface from each document and lets a project manifest state explicit policy, and its [output contract](project.md#output-trust-boundary) distinguishes schema validation, reference checks and editorial review. The library under `src/` is paused. Specification and architecture keep the sections on both below their first part. [Derivation](derivation.md) describes how the three edition editors came about.

## Documentation maintenance

This index owns the shared documentation schema version in its top-level `version` field. Other knowledge documents inherit it and omit that field. Change this version only when the shared document contract changes, such as required metadata or document functions. Content edits do not require a schema version change or edits to unrelated documents.

Frontmatter status describes document maturity. Consolidated reference documents use `complete`; the ongoing journal uses `active`. Neither value claims software release acceptance or scholarly ratification.

Each document's `updated` date records its latest substantive change. Removing an inherited version field alone preserves that date. Git identifies the complete content revision. Nested `template.version` identifies the source template and changes only when adopting a different template version. The frozen SZD contract in [converter-reference.md](converter-reference.md) retains its independently owned top-level version.

The required process document is the decision [journal](journal.md). Its `## Open` section, always present at its beginning, contains received deltas awaiting integration; its empty state is `Nothing open.`. A journal entry records a processed delta's source, destination and outcome. Accepted requirements of the core belong in the [specification](specification.md), and its work in the [plan](plan.md). The [0.2.0 release scope](../reports/implementation-plan-0.2.0.md) belongs to the frozen application.

## Documents

| Document | Owning question |
| --- | --- |
| [Project](project.md) | What problem does teiCrafter solve, for whom, and within which boundaries? |
| [Data](data.md) | Which input, output, manifest, provenance, review, and stand-off forms does the frozen application preserve or create? |
| [Specification](specification.md) | Which requirements does the editor core meet, which check shows it, and what is not part of version 1.0? |
| [Architecture](architecture.md) | How is the core laid out, where do edition, library layer, save path and trust boundaries run, and how was the frozen application built? |
| [Design](design.md) | How does the interface of the frozen application expose document structure, risk, provenance, and review? |
| [Views](views.md) | Which surfaces present a document in the source-first editor, on what comparison evidence, and what carries over from the prototypes? |
| [Testing](testing.md) | Which evidence supports each technical and editorial claim about the frozen application and the paused library? |
| [Integration](integration.md) | Which contracts connect the frozen application to project repositories, schemas, images, and model services? |
| [Derivation](derivation.md) | What does a derived project version inherit, which base coupling does it meet, and which derivations are observed? |
| [Worked examples](worked-examples.md) | How do representative editorial workflows exercise those contracts in the frozen application? |
| [Wenzelsbibel](wenzelsbibel.md) | Which editorial models, project forms and cross-file conventions support the Wenzelsbibel workspace of the frozen application? |
| [Converter reference](converter-reference.md) | Which frozen contract governs the SZD Page-JSON conversion lane? |
| [Plan](plan.md) | What is the next step, how does a work package proceed with the operator, and which packages lead to version 1.0 of the core in three milestones? |
| [Open work in the frozen application and the paused library](plan-frozen-application.md) | Which decisions, defects and dormant steps stay open in the application under `docs/` and the library under `src/`? |
| [Variant: one editor core](variant-common-core.md) | Why did the product change to an editor core, what is its goal, and which decisions were taken? |
| [Journal](journal.md) | Which received deltas still require verification and integration, and which triggers, decisions, and reasons led to the current state? |
| [Journal archive](journal-archive.md) | Which full journal entries stand behind the condensed ones? |

## Reading routes

To use the published application with an existing manifest, start by [opening the edition project](../README.md#open-an-edition-project). See the [test guide](../test/README.md) for executable checks and the [report index](../reports/README.md) for dated evidence and release planning. Requirements in a plan are not claims that the feature is complete. A passing run certifies its recorded revision, fixtures and environment only. For current reference checks see [testing](testing.md) and the [letter and page index](../test/README.md#letter-and-page-index).

For session re-entry, read [CLAUDE.md](../CLAUDE.md), this index, the `## Open` section of the journal and the latest journal decision. Follow their links to the owning contract and the [editorial completion report](../reports/editorial-completion-2026-09-11.md). Check Git for the actual branch, revision and uncommitted changes before continuing.

Repository knowledge uses standard Markdown. Established public filenames remain stable, including `wenzelsbibel.md` for the specialized editorial contract and `worked-examples.md` for editorial recipes. `reports/` owns dated observations and the release scope catalogue. The browser source of the core lives in `core/docs/`, and that of the frozen application in `docs/`. `dist/` is generated build output of the frozen application. Rights-local editions remain external to the repository.

Current facts belong to their owning knowledge document. Reports retain historical observations; link a follow-up instead of rewriting an old failure as a pass. Keep upstream documentation, licences and the frozen converter contract intact unless their actual source or contract changes.

## Vocabulary of the frozen application

These terms describe the frozen application under `docs/`. The terms of the editor core stand in the [specification](specification.md).

**Document inventory** records TEI elements, attributes, values, reading text, facsimile pointers, and schema processing instructions without treating foreign namespace lookalikes as TEI.

**Source Profile** composes structural evidence from the document, optional conservative Schema Profile evidence, and project policy. It expresses capabilities such as pages, entries, speech turns, records, apparatus, facsimiles, and header metadata. A profile can expose several capabilities at once.

**Navigation Model** materializes source-backed channels and chooses a primary channel. A dictionary can therefore navigate by entries while retaining page and section context. Token cells and text-run cells may coexist inside one navigation unit.

**Schema Profile** extracts conservative authoring evidence from ODD, RelaxNG, or XSD. It never substitutes for validation. Broad or incomplete schemas contribute positive hints and cannot safely forbid document capabilities.

**Project manifest** is the declarative policy layer in `teicrafter.project.json`. It can bind files to document types, provide an ordered schema set, select a primary navigation channel, disable inappropriate capabilities, and declare project-specific authoring, image, interchange, and LLM settings.

**Output schema gate** validates the projected XML intended for Save or Download. It binds the result to the document session, revision, schema set, and output projection. Any invalid, unavailable, missing, or stale result blocks output. TEI All is the repository default when the project supplies no schema.

**Header inventory** exposes every element and ordinary attribute below the document's TEI header. Simple text and attribute values are directly editable. Mixed, structured, self-closing, and namespace-sensitive content remains visible through exact XML editing.

**Review Record** is a TEI `revisionDesc/change` that identifies the reviewed navigation unit through a stable target and records reviewer, time, status, rationale, and a source-scope fingerprint. Current review requires matching content evidence; historical records and annotation coverage remain separate.

**Stand-off span group** represents a continuous cross-structure selection or a discontinuous selection as one TEI `spanGrp` containing one or more `span` elements. Exact boundary anchors preserve the source text and support round-trip projection.

**Staged input** is a visible inline, XML, metadata, entry, witness or Wenzelsbibel form edit that has not yet entered canonical XML. Apply may fail without losing the entered value; navigation and unrelated mutations must preserve it.

**Recovery checkpoint** stores the active session, staged input and attached project documents locally. A **Working copy** exports that unfinished state as portable JSON without schema authorization. A **Project package** is a ZIP delivery artifact whose XML members have passed their respective schema sets and the [collection reference check](architecture.md#output-and-file-operations). Downloading either artifact retains recovery.

**Entry workspace** manages source-backed dictionary entries or encyclopedia articles within the active document. Batch changes require an explicit target selection and a current preview.

**Witness reading** chooses an explicitly attributed apparatus branch for a selected local witness. Missing or ambiguous attestation is disclosed. Text outside the apparatus remains base text.

**Accepted AI provenance** retains the origin pointer and records human acceptance and the confirming person separately. Acceptance is not a schema result or a fingerprinted review of the surrounding navigation unit.

**Open provider adapter** is an application-code extension point for nonstandard LLM protocols. A custom OpenAI-compatible endpoint is configurable in the interface. Project manifests remain declarative and cannot inject executable adapters.

## Evidence boundary

The evidence below concerns the frozen application under `docs/`.

The [sample letter setup](../docs/data/editor/hsa-7711/README.md) pairs a transcription with its project configuration. The [browser checks](testing.md#fidelity-and-adversarial-checks) distinguish saving into a granted folder from downloading a single file.

The [editorial completion report](../reports/editorial-completion-2026-09-11.md) owns the full local run with real Wenzelsbibel sources, the independent Linux CI result, exact revisions, input hashes, toolchain, omissions and measured validation latency. The local run exercises both Chromium and Firefox. CI uses redistributable fixtures and explicitly records missing rights-local inputs.

Historical real UFBAS runs remain prior evidence; the final local editorial run did not have that source. Passing code and schema checks establish the recorded technical behavior. Scholarly adequacy, a complete review of the edition and user acceptance remain separate. [Testing](testing.md) defines how these claims are evaluated and reproduced.
