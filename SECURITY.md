# Security and data handling

teiCrafter is a static browser application for editing TEI-XML. This document
describes its local storage, its external network requests, and how to report a
vulnerability.

This document covers the application published from `docs/`. The editor core
under `core/` is not published yet and carries no Content Security Policy in
its starting state. In that state it requests the IIIF manifests and images of
the Stefan Zweig Digital edition from GAMS or from a manifest address the user
enters and, only when the user asks, the lobid-gnd search, and it keeps preferences but no document text in browser
storage. Its requirements on network, files and edition code stand under
"Trust boundaries" in `knowledge/specification.md`, and its trust boundaries
under "Trust boundaries" in `knowledge/architecture.md`. A security document
for the core is written before its release (`knowledge/plan.md`).

## Scope

teiCrafter has no application backend, user account system, telemetry, or
teiCrafter-operated data service. The deployed application consists of static
files served from GitHub Pages. Opening, editing, and saving an edition uses the
local browser and file system. Optional features can still send data directly
from the browser to external services.

## External data flows

| Action | Data sent | Destination | Trigger |
|--------|-----------|-------------|---------|
| Open, edit, and save TEI | No edition content is sent to teiCrafter or a model provider | Local file system or browser download | User opens or saves a file |
| New from text (LLM) | Pasted source text, project or built-in mapping instructions, the selected model request, and the provider credential where required | The selected LLM provider, or a locally configured Ollama endpoint | User enables AI features and submits the generation form |
| Propose (AI) | Text from the current folio, the project prompt, mapping, allowed annotation vocabulary, the selected model request, and the provider credential where required | The selected LLM provider, or a locally configured Ollama endpoint | User enables AI features and selects Propose (AI) |
| Authority lookup | The search term and register-specific options, including the GeoNames username when used | Wikidata, lobid/GND, or GeoNames | User runs a lookup; a project manifest can enable automatic querying when the lookup interface opens |
| Facsimile display | Image or IIIF requests and normal HTTP request metadata | The image host or IIIF service referenced by the document or project | The facsimile viewer loads a remote image source |
| Schema loading | Requested schema/dependency URLs and normal HTTP request metadata | Schema hosts configured by the project or session | Source-profile inspection or output validation resolves a remote schema resource |
| ICONCLASS lookup | The manually entered search term or selected notation | iconclass.org | User submits a search or requests a concept in the Wenzelsbibel image form |

The application code, fonts and OpenSeadragon viewer are served from the same
origin as teiCrafter. A Content Security Policy prevents third-party scripts
from running in the editor context. Remote connections remain available for
the explicit LLM, authority and facsimile actions listed above.

LLM, authority and ICONCLASS requests use `credentials: 'omit'`, so browser cookies are
not attached to those requests. Data sent to an external provider is governed
by that provider's terms and data-handling policy.

Provider credentials travel in different places. OpenAI, Anthropic, DeepSeek and
DashScope receive the key in a request header. Gemini receives it as the `key`
query parameter of the request URL, so the key can appear wherever request URLs
are recorded, for example in a proxy or a browser extension. Use a restricted
key for Gemini.

The custom OpenAI-compatible endpoint sends the same text and, if entered, a
bearer key to the address the user types. The editor accepts `http:` as well as
`https:` addresses so that a local server can be used. A key sent to an `http:`
address on another machine is not encrypted in transit. The endpoint address is
kept in `localStorage`; the key is not.

## Local browser storage

| Data | Storage | Retention and purpose |
|------|---------|-----------------------|
| API keys | Memory only | Held in a module-scoped map for the page session and cleared by a reload or tab close. Keys are sent only with requests to the selected provider. |
| AI preferences | `localStorage` | Selected provider, model, and the AI-enabled preference. No API key is included. |
| Editor preferences | `localStorage` | Global text zoom and per-document layout state, including pane split, collapsed state, active panel, and reading mode. The document name forms part of the layout key. |
| Document recovery | `IndexedDB` | Independent session checkpoints contain canonical XML, unfinished inline/source/metadata input, project/schema settings and image blobs. They remain until explicit discard or a complete native save. Storage quota failures are reported. A legacy localStorage draft is deleted only after successful migration. |
| Working copy | User-requested JSON download | A portable copy of the checkpoint, including base64 image bytes. It is unvalidated editing state. Downloading it does not remove browser recovery data. |
| Recent files | `IndexedDB` | Up to five file names, timestamps, and File System Access handles. File contents are not stored in this list. The browser requests permission again when a recent file is reopened. |
| Open document and page images | Page memory, recovery checkpoints and local file handles | Used during editing and recovery. A project-folder save writes the TEI and uploaded page images into the document's directory. Different existing image bytes are not overwritten. A separately selected facsimile folder remains read-only; its loaded image blobs may be included in a working copy or recovery checkpoint. |

Browser storage is local to the browser profile and origin. Other people or
software with access to that profile may be able to inspect it. Clear the
recovery entry from the empty editor and clear site data in the browser when
working on a shared device.

Wenzelsbibel companion XML files stay in page memory as reference snapshots and are not included in recovery or a Working copy of the active document. Reattach them after reopening. PAGE XML conversion runs locally. Vocabulary-schema validation sends the source to a same-origin worker, with no edition upload to an external validator.

The production build copies only versioned runtime data, schemas and vendor files. Ignored local corpora and working extracts are not committed, so neither the published `docs/` nor the build contains them.

## Machine-generated content

The AI on-ramp marks a generated draft as machine-generated and unreviewed.
Propose (AI) inserts individual proposals with `resp="#ai"` and renders them in
the AI colour. Inline proposals provide confirm and reject controls in the layers
inspector; proposed standOff notes provide the same controls at their note marker.
Confirmation retains the complete responsibility list and records acceptance separately. Accepted origin remains visible and persisted. These markings communicate provenance and editorial decisions; they do not validate the model output.

## Reporting a vulnerability

Report security issues by email to office@dhcraft.org and include enough detail
to reproduce the problem. Avoid opening a public issue for an unpatched
vulnerability.
