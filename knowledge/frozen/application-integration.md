---
title: teiCrafter Integration Contracts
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
created: 2026-06-07
updated: 2026-12-16
language: en
topics: ["[[TEI XML]]", "[[Data Flow]]", "[[HTR Pipelines]]"]
related: [project, data, specification, architecture, design, testing, derivation]
---

# teiCrafter Integration Contracts

This document describes the frozen application under `docs/`. The contracts of the editor core under `core/` stand in the [specification](../specification.md) and [architecture](../architecture.md).

## Exchange boundary

TEI is the primary exchange object. A project may add a manifest, schemas, image resolution, model mapping and a target-format projection. A bare document remains openable without project configuration. Source structure supplies interface evidence; project policy supplies editorial choices that cannot be inferred safely.

```text
upstream source
  -> optional deterministic conversion
  -> TEI with optional project configuration
  -> editorial work on canonical source
  -> exact target projection
  -> supported pointer checks against the projected XML and attached companions
  -> authorization by every effective schema
  -> native file or portable download
```

[Data](application-data.md) defines the encodings; [architecture](../architecture.md) locates their implementation. [Testing](application-testing.md) defines evidence required for interoperability claims. Results for particular sources and environments belong in [dated reports](../../reports/README.md).

## Project folder and schema handoff

A granted project folder can supply independently openable TEI, plaintext, schema resources, model-mapping Markdown and local images. `teicrafter.project.json` belongs at the granted root. Its `files` keys use paths relative to that root, including directories for nested documents. [The manifest contract](application-data.md#project-manifest) defines the document types, defaults and ordered schema set. Mapping text is declarative source context and cannot execute code. A malformed manifest produces a status message and the folder opens without its settings. See [the editor workflow](../../README.md#open-an-edition-project) for opening an existing folder.

Upstream producers encode real navigation anchors. Page milestones and surfaces support page or facsimile navigation; entries, article divisions, speech turns, records, corpus members and source documents retain their TEI structures. Several channels can coexist. `uiProfile` can choose among available channels or suppress an inappropriate capability. An unsupported requested channel produces an issue and a source-backed fallback.

Schema resources have two roles. Conservative inspection supplies authoring evidence, while complete execution decides whether an exact output is authorized. Missing resources leave inspection evidence unknown and block schema-gated output. Every configured schema must succeed. A target-format conversion runs before validation, so the target repository receives the representation that was actually checked.

Served schemas resolve relative URL dependencies. Granted folders resolve nested relative RelaxNG and XSD resources within their root, with cycle and traversal limits. A standalone schema upload does not grant access to neighbouring files. XML catalogs and portable implicit dependency discovery remain outside the contract. Raw and compiled Schematron must satisfy the [supported runtime forms](application-data.md#schema-set-and-validation-result).

An uploaded override belongs to its document and replaces that document's project set until reset. Project collections and recovery retain those choices separately. New companion documents receive their own defaults. Opening a package restores schema settings; it grants no continuing validation authorization.

## Deriving a project version

The [derivation notes](../derivation.md) distinguish configuration of the unmodified application under `docs/` from code adaptations in separate repositories. They record the base paths relevant to a fork and the boundaries of asset reuse by a standalone editor.

## Downstream editorial evidence

Projects can use the complete TEI header. The generic metadata interface exposes scalar fields and exact XML for structured content; specialized witness operations also create and edit supported header structures. Existing project-specific declarations remain preserved. Responsibility pointers used for generated material must resolve to local declarations after save and reopen.

| Evidence | Downstream interpretation |
| --- | --- |
| [Review Record](application-data.md#review-record) | A header revision change targets a unique source unit; current review requires its verified scope fingerprint to match |
| [Stand-off annotation](application-data.md#cross-structure-and-discontinuous-annotations) | A span group is one semantic annotation with ordered segments; flattening it loses discontinuity semantics |
| [Machine provenance](application-data.md#machine-provenance) | Origin survives acceptance through separate responsibility and acceptance tokens |
| [Entry and witness encoding](application-data.md#entry-and-witness-encodings) | Scalar forms edit supported mappings; apparatus attribution follows explicitly encoded pointers |

A review certifies only its encoded source scope. Annotation presence, historical markers and external register changes have separate semantics. Projects that require centrally controlled reviewer identities or rationale vocabularies must supply that editorial policy.

Entry duplication rewrites supported pointers inside the copied subtree. Deletion and batch checks operate within the active XML file. Cross-file references therefore require a separate editorial check. List sorting preserves source order, and a batch does not imply project-wide ID relinking or text replacement.

Witness reading selection changes a projection and preserves the exchange XML. Missing or ambiguous attribution remains explicit. External definitions and unsupported apparatus-location methods require source-level interpretation; the editor does not claim a complete reconstruction of witness text.

A target vocabulary must be able to represent current annotations. The inline-GND projection blocks cross-structure, discontinuous and overlapping spans that it cannot encode. No automatic flattening supplies a substitute target.

## Wenzelsbibel

The codex supplies word-level diplomatic text, `@orig` and `@norm`, page and line milestones, surfaces, graphics, zones and stand-off apparatus. Project identity or an explicit manifest workspace selects the specialization. IIIF resolution maps graphics to image services; source point geometry can provide zone bounds where rectangle attributes are absent.

The image-annotation document references the codex through cross-file `corresp` and range expressions. Shared persons, places and peoples reside in a separate register document. The workspace resolves links against explicitly attached, retained companion snapshots and edits the active file. Each companion keeps its own source, encoding, images, schemas and dirty state through switching, recovery and Working copy.

Those snapshots do not watch the filesystem. Later external changes require explicit loading and reconciliation. A validated project package delivers the retained XML collection as one artifact. Native Save remains document-local and does not provide an atomic write to every original file.

PAGE XML with optional METS produces a separate draft with recorded ordering and diagnostics. The [Wenzelsbibel contract](wenzelsbibel-workspace.md) owns its mapping, apparatus, verse, register and image forms and the authored editorial schema. A declared project schema set overrides bundled defaults. Schema validity does not establish the scholarly correctness of those choices or substitute for a missing source-project schema.

Local originals and redistributable structural twins have separate evidence roles, described in [testing](application-testing.md#real-material-and-reproducibility). An interaction claim based on the complete original codex must identify a run that actually supplied it.

## Other source projects

### UFBAS

The Urfehde object opens as a complete TEI book without a required manifest. Source evidence provides navigation and header access; repository TEI All supplies the default output schema. The portable file-and-download workflow supports review and output in Chromium and Firefox. The original remains local, and current whole-book or accessibility evidence requires a run with `UFBAS_TEI` supplied.

### Jeanne Hersch and zbz-ocr-tei

Hersch stores person, organisation and work references inline through GND-oriented attributes. `fromInlineGND` lifts them into the working register projection; `toInlineGND` derives the target for schema-gated output. A manifest declares `interchange: "inline-gnd"`, or a bare source is recognized by the exact `TEI@type="naegeli"` signature. An unchanged source remains a fixed point.

Local facsimile graphics can be granted separately. They remain external resources and are not implicitly copied by Save. Firefox retains the portable XML workflow when directory handles are unavailable.

### Stefan Zweig Digital and szd-htr

The upstream combination of catalogue TEI and handwriting-recognition Page-JSON requires deterministic conversion before editor intake. [Converter reference](../converter-reference.md) owns the frozen byte-level contract. The converter remains a separate boundary so extraction changes cannot silently redefine editor semantics.

Converted TEI uses the same source profiles, metadata, review, annotation and output gate as other documents. A manifest can add type-specific markup, schemas, images and model mapping. [Worked examples](application-worked-examples.md) connects these exchanges to concrete objects.

## Model and authority services

Project data supplies editorial prompts, mapping text, responsibility and provider-neutral context. Transport is trusted application code. Built-in providers and a custom OpenAI-compatible endpoint cover standard JSON protocols; `registerProviderAdapter` permits trusted bundled code to implement request construction and response extraction for another protocol. A manifest cannot load executable adapters.

Endpoint validation rejects embedded credentials. Keys remain in memory, and model requests omit ambient browser credentials. Explicit model actions transmit their supplied source context; generated TEI and proposals then enter structural checks, provenance and human review before schema-gated output. Model availability is optional for deterministic editing.

Image and authority requests use their declared external services. Wenzelsbibel ICONCLASS lookup sends user-entered terms or selected notations to the official service. It does not send the edition text. lobid-gnd ranks a surname-only query poorly for historical persons, so a person search combines the selection with context such as the date of the document, and persons without a GND record need a project person register. Service responses remain suggestions or resolved resources until the user applies a supported source mutation.

## Browser files and deployment

Local file input and schema-gated Blob download form the portable contract in Chromium and Firefox. Native File System Access can add save-in-place, project-folder access, image folders and local schema dependencies where supported. Detection occurs at the action boundary. When no writable handle is available, Save uses the download path and directory-dependent actions explain their unavailable capability.

Save and Download check supported references across the attached XML collection but validate the schemas of the active output only. Native Save writes only the active XML member. Other files in an opened folder do not join the collection automatically. [Project package](application-data.md#validated-project-package) checks every member against its own schemas.

On the first folder save, [filename allocation](../../docs/js/editor/file-target.js) checks a proposed alternate name before creating the file. If `letter.xml` already exists, saving as `letter (1).xml` could redirect `letter.xml#b` to the occupied file. The editor refuses the rename rather than rewriting the XML or requesting a fallback download. The guard checks both the desired and proposed name, including whole-file references, encoded paths and case variants. Bare `#b` references remain local after a rename. A free name or an explicit edit of the link permits another attempt.

Native Save checks file identity and external modification before writing, then rechecks the captured source and authorization across asynchronous operations. XML and required image writes are separate browser file operations. Storage failures and superseded writes retain recovery; a requested download does not prove persistence on disk.

Working copy provides unfinished-state transport. Project package provides a validated collection ZIP. Both restore without native handles, and later outputs require current authorization. External facsimile-folder resources remain outside implicit native Save attachments. [Data](application-data.md#validated-project-package) defines archive validation and supported import layouts; [architecture](application-architecture.md#output-and-file-operations) defines currentness and cancellation.

GitHub Pages is configured to publish `main:/docs` as directly served modules. CI builds and verifies `dist/` and uploads that deployable artifact separately. Those deployment paths require their own runtime evidence. Local development hosts expose every built-in example through `FEATURES.examples`; the public deployment loads only the examples listed in `FEATURES.publicExamples`, currently the CC BY letter `o_szd.1079` of Stefan Zweig Digital, whose licence its `NOTICE.md` records. The start page links that example and renders its editions gallery from `docs/data/derivations.json`. The public editor accepts user-supplied files. A missing local example or an HTML fallback response cannot be accepted as an XML edition.

## Research-document draft exchange

An external research pipeline can encode complete source pages with zero-width anchors and native `spanGrp` evidence. Proposed, accepted and rejected assertions retain separate status. Only recorded human acceptance may produce accepted correspondence metadata. Original source variants and fingerprints may remain in a TEI note payload owned by that pipeline. teiCrafter preserves that payload as source XML; it does not reconcile a changed reading with an external source fingerprint. The upstream importer must verify the complete projection and either reconcile deliberate changes explicitly or refuse a stale payload. Generic editor schema success alone does not establish that upstream invariant.
