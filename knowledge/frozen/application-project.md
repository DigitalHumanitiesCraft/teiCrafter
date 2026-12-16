---
title: teiCrafter Project Overview
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Projekt-Wissensdokument
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/project
status: archived
created: 2026-02-05
updated: 2026-12-16
language: en
topics: ["[[Digital Scholarly Editing]]", "[[TEI XML]]", "[[Scholar-Centered Design]]"]
related: [data, specification, architecture, design, journal, integration, plan, testing, worked-examples, wenzelsbibel]
---

# teiCrafter Project Overview

This document describes the application under `docs/`, which stays published and unchanged until version 1.0 of the core replaces it at the public address. The product since 2026-12-14 is the editor core under `core/` ([project](../project.md), [decision record](../variant-common-core.md)).

## Identity

teiCrafter is a client-side editor for existing TEI documents and deterministic or model-assisted TEI drafts. It gives editors a readable work surface while retaining the source document as the canonical state. Exact offset splices preserve source bytes outside an intentional edit, including whitespace, prefixes, attribute order, comments, processing instructions, and entity spellings.

The tool serves editors who must correct, annotate, review, and return heterogeneous TEI without first translating every project into one internal edition type. Its central contribution is a compositional Source Profile. The profile derives capabilities and navigation from the loaded TEI, can receive conservative Schema Profile evidence, and accepts explicit project policy from a manifest.

This repository holds the knowledge about the software and the code of the editor core under `core/`, from which the tool of an edition is derived. The editions are tools of their own in repositories of their own, among them szd-teiCrafter and hersch-teiCrafter, and no edition runs in this repository. The Wenzelsbibel editor stays a separate product ([derivation](../derivation.md)). The application under `docs/` stays published and unchanged until version 1.0 of the core replaces it at the public address, and editors can use it with an [existing project manifest](../../README.md#open-an-edition-project). The library under `src/` has no application shell, and its [rebuild is paused](application-plan.md#rebuild-phase).

## Product promise

An editor can open a TEI document without prior configuration. The interface identifies source-backed navigation channels and selects a safe primary channel. A paginated dictionary can expose entries, pages, and sections together. A spoken corpus can navigate by corpus member or speech turn. A critical edition can expose apparatus and logical structure. Token cells and text-run cells can coexist within the same document.

Common editorial work remains direct. The editor supports reading-text correction, inline and stand-off annotation, entity registers, authority identifiers, facsimile alignment, dual readings, source XML, complete header inspection, review records, Undo and Redo, and schema-gated output. Project manifests add editorial vocabulary, schemas, image resolution, document-type policy, interchange formats, and model instructions.

## Editorial workflows

| Task | Current route | Remaining depth |
| --- | --- | --- |
| Transcribed letter to TEI | Deterministic letter starter, metadata, reading text and exact XML | Project-specific correspondence forms |
| Existing charter or legal source | Source-derived navigation, full header inventory, entity registers, exact XML | Dedicated diplomatic and legal-source forms |
| A set of lexicon entries | Separate starters, filterable entry details, creation, safe duplication, reference-protected deletion and previewed document-local batches | Project-specific fields and operations across several entry files |
| Reading without editing | Explicit read-only mode, witness selection, disclosed attestations, source inspection and exact witness XML | External witness resolution and reconstruction of unencoded witness text |
| Wenzelsbibel transcription and annotation | Specialized transcription, commentary, Bible mapping, image annotation, registers, project checks and PAGE import within the common editor | Scholarly ratification of the local editorial profile and review of the resulting edition |
| Facsimile correction and review | Text/image alignment, annotations, proposals and fingerprinted review records | Cross-document transactions and a real editorial pilot |

The interface adapts to actual TEI structure, schema evidence, project policy and the selected task. A starter supplies initial XML; it does not make every document of that genre compatible with a specialized form. The [implementation plan](../../reports/implementation-plan-0.2.0.md) owns the release scope and acceptance criteria.

## Scholarly control

The human editor authorizes substantive changes. Optional model output enters as visibly unverified material with durable provenance. Confirmation retains its origin and records human acceptance separately. Editorial review records who reviewed a source-backed unit and the content to which that review applied; later edits can make it historical. Annotation coverage, model acceptance and editorial review remain distinct facts. Their encodings are owned by [data.md](application-data.md), and their visible treatment by [design.md](application-design.md).

Cross-structure or discontinuous selections can use stand-off spans within one document. An interchange format must be able to carry those relations before output is permitted. The [integration contract](application-integration.md) defines the project boundaries.

## Output trust boundary

Save and Download validate the exact projected TEI against every effective schema. An invalid, unavailable, missing or stale result blocks output. TEI All supplies the default when the project provides no schema. [Data](application-data.md#schema-set-and-validation-result) defines the schema precedence and what each result applies to. A schema pass alone cannot authorize delivery. The [reference check](application-architecture.md#output-and-file-operations) can still block a schema-valid document, for example when an attached index points to a missing paragraph. Neither check records editorial review or establishes scholarly adequacy. Without a collection a bare missing fragment is advisory, but a broken named self-link can still block output.

Working copy preserves unfinished input and attached project documents independently of schema validity. Project package validates each XML member before producing one ZIP. Native Save writes the active file. Requesting a download preserves recovery because the browser cannot establish that the user saved the artifact. [Data](application-data.md) owns the portable formats; [testing](application-testing.md) distinguishes output authorization from independent fidelity evidence.

## Browser and deployment model

teiCrafter is a static application with no mandatory server. It targets the Browserslist `baseline widely available` set. The browser suite covers the fallback path in Chromium and Firefox. File input and direct download provide the portable path. Native File System Access remains capability-gated and enables in-place project and file workflows where the browser provides it.

The [deployment contract](application-integration.md#browser-files-and-deployment) states how GitHub Pages publishes the application and how the checks workflow builds and packages `dist/`. All built-in examples are available on local development hosts; the public editor opens the researcher's local files through Load and offers the freely licensed Stefan Zweig Digital letter as its one public example. Both forms of delivery use the same local XML and schema-worker model.

External LLM services are optional. Built-in providers and a configurable OpenAI-compatible endpoint share one catalogue. Application code can register adapters for other JSON protocols. API keys remain in memory, requests omit ambient credentials, and manifests cannot inject executable provider logic.

## Representative material

| Material | Structural contribution | Evidential role |
| --- | --- | --- |
| UFBAS Urfehde book | Whole-book pagination, mixed header, page source, annotations, and download fallback | Historical real browser evidence; rerunning requires the local source and is reported separately from synthetic coverage |
| Wenzelsbibel Codex 2759 | Word tokens, diplomatic and normalized readings, surfaces, zones, IIIF images, TEI-level apparatus, and cross-file image annotations | Local real-object editing and exact-output evidence in both browsers; synthetic fixtures supply the reproducible workspace and recovery suite |
| Jeanne Hersch corpus | Line-oriented text, inline GND interchange, facsimile zones, and project-specific reconciliation | Real project-boundary and round-trip evidence |
| Stefan Zweig Digital material | Catalogue TEI plus upstream Page-JSON | Converter and project-manifest integration evidence |
| Type-diverse synthetic TEI | Dictionary, drama, spoken corpus, correspondence, critical edition, facsimile, source document, and mixed structures | Reproducible Source Profile and navigation coverage |

## Boundaries

teiCrafter preserves arbitrary TEI through exact source views and targeted splices. Form projections intentionally cover only operations with a lossless mapping back to the source. Complete reformatting, wholesale DOM serialization, silent schema repair, and automatic scholarly acceptance fall outside the product contract.

Schema inspection contributes conservative evidence to authoring. It leaves unknown capabilities available for source inspection and cannot silently suppress observed TEI structures. Output validation independently requires a successful result for the complete effective schema set.

The [Wenzelsbibel specialization](wenzelsbibel-workspace.md) edits the codex, separate image annotations and shared registers within one persistent document collection. It provides a local editorial model for peoples, Bible references and image-record checks. The original `Bilderfassung.sch` was unavailable; the supplied profile still requires scholarly ratification. PAGE import produces a separate draft for review. Concurrent editing and an atomic transaction across several external files remain outside the product contract.

Entry management likewise changes the active XML document. Its deletion protection covers references to the selected subtree within that file, and its batch fields are limited to local language and number attributes. Witness reading requires explicit attestation; absent or ambiguous attribution never establishes agreement with the base text. Unsupported compound pointer semantics and structured field inverses remain visible through exact XML.

The [editorial completion report](../../reports/editorial-completion-2026-09-11.md) establishes the tested technical scope and real-codex performance. The initial full validation of a large codex remains costly, even though identical successful results can be reused. The frozen application remains a research preview.

## Project origin and comparisons

The project began as a FORGE 2023 prototype and is developed independently by Digital Humanities Craft. Citation information is maintained in the [README](../../README.md#citation).

LEAF-Writer is a candidate for a comparative editing study. Exact-source mutation, source discovery and output validation are dimensions to measure. A direct empirical round-trip comparison with a running instance remains outside the evidence base; the repository makes no claim of exhaustive market coverage.

## Vocabulary of the frozen application

These terms describe the frozen application under `docs/`. The terms of the editor core stand in the [specification](../specification.md).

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

**Recovery checkpoint** stores the active session, staged input and attached project documents locally. A **Working copy** exports that unfinished state as portable JSON without schema authorization. A **Project package** is a ZIP delivery artifact whose XML members have passed their respective schema sets and the [collection reference check](application-architecture.md#output-and-file-operations). Downloading either artifact retains recovery.

**Entry workspace** manages source-backed dictionary entries or encyclopedia articles within the active document. Batch changes require an explicit target selection and a current preview.

**Witness reading** chooses an explicitly attributed apparatus branch for a selected local witness. Missing or ambiguous attestation is disclosed. Text outside the apparatus remains base text.

**Accepted AI provenance** retains the origin pointer and records human acceptance and the confirming person separately. Acceptance is not a schema result or a fingerprinted review of the surrounding navigation unit.

**Open provider adapter** is an application-code extension point for nonstandard LLM protocols. A custom OpenAI-compatible endpoint is configurable in the interface. Project manifests remain declarative and cannot inject executable adapters.

## Evidence boundary

The evidence below concerns the frozen application under `docs/`.

The [sample letter setup](../../docs/data/editor/hsa-7711/README.md) pairs a transcription with its project configuration. The [browser checks](application-testing.md#fidelity-and-adversarial-checks) distinguish saving into a granted folder from downloading a single file.

The [editorial completion report](../../reports/editorial-completion-2026-09-11.md) owns the full local run with real Wenzelsbibel sources, the independent Linux CI result, exact revisions, input hashes, toolchain, omissions and measured validation latency. The local run exercises both Chromium and Firefox. CI uses redistributable fixtures and explicitly records missing rights-local inputs.

Historical real UFBAS runs remain prior evidence; the final local editorial run did not have that source. Passing code and schema checks establish the recorded technical behavior. Scholarly adequacy, a complete review of the edition and user acceptance remain separate. [Testing](application-testing.md) defines how these claims are evaluated and reproduced.
