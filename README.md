# teiCrafter

A browser editor for creating, reading and editing TEI XML with exact source preservation.

[Open the published editor](https://digitalhumanitiescraft.github.io/teiCrafter/) | [Open an edition project](#open-an-edition-project) | [Project knowledge](knowledge/INDEX.md)

teiCrafter is a research preview developed with coding agents. It is not a finished or supported product, and its results need checking before any reuse. Feedback belongs in the [issues of the repository](https://github.com/DigitalHumanitiesCraft/teiCrafter/issues). This repository is being re-formed. Since 2026-12-14 the editor is developed as an editor core under `core/`, formed from the Stefan Zweig Digital editor and not yet published ([project](knowledge/project.md), [plan](knowledge/plan.md#milestones-of-version-10)). The repository holds the knowledge about the software and the code of that core, from which the tool of an edition is derived, while each edition keeps its tool in a repository of its own. The published editor is the earlier application under `docs/`, which stays online and unchanged until version 1.0 of the core replaces it at the public address. The sections below describe that published application, and the [verification reports](reports/README.md) state what has been tested in it.

## What editors can do

| Task | Current route |
| --- | --- |
| Turn a transcription into TEI | Load... > New document...; choose a transcription, letter, charter, legal-source, dictionary-entry or encyclopedia-article starter and supply the known facts. |
| Edit an existing TEI document | Open or drop a UTF-8 XML file. Use Reading text, XML source and Metadata; the source remains canonical. |
| Manage lexicon entries | Use the dictionary or encyclopedia starter, or open existing entries. Entries supports search, completeness checks, creation, safe duplication and reference-protected deletion. Preview language or number changes across an explicit selection before applying one undoable batch. |
| Read and inspect TEI | Choose Read only. Navigation, source inspection and copying remain available. Witnesses exposes encoded attestations, reading alternatives and witness descriptions. |
| Work on historical-source metadata and indices | Inspect the complete header, edit safe fields, open structured content as exact XML, and manage supported register entities and their references. |
| Compare text with a facsimile | Open encoded image references or attach a local image folder where the browser provides that capability. |
| Preserve unfinished work | Download a Working copy containing the active XML, unfinished fields, attached project documents, their settings and loaded images, or restore a local browser checkpoint. |
| Deliver attached project documents | Project package validates every XML file against its own schema set before requesting one ZIP download. Native Save writes the active document. |

The interface derives its navigation and editing capabilities from actual TEI structure. Entries, pages, speech turns and sections can coexist. A project manifest can refine that choice and supply schemas, vocabulary, indices, images and interchange settings. Genre-specific starters provide an initial encoding; existing documents are not converted into templates to fit a form.

## Quick start

1. Choose Load... > Open TEI or text... to open a single file, or Load... > New document... for a deterministic starter. To use an existing project manifest, [open the edition folder](#open-an-edition-project).
2. Inspect the source-derived navigation and the Source context panel. Double-click a supported text run, or focus it and press F2, to edit. Use XML source for operations without a safe form mapping.
3. Use Metadata for the complete header and Index for supported registers. Select reading text to annotate it. Apply, cancel or reset unfinished fields before changing their context.
4. Save or Download validates the exact TEI output against every effective schema. Invalid, unavailable or stale validation blocks output. A successful result does not record editorial review. [Reference checks](#output-and-reference-checks) can also block a schema-valid file.
5. Use Working copy whenever unfinished input, unavailable schemas or attached images need preservation. A requested download does not establish a durable savepoint or remove recovery.

Open project folder and in-place Save use the browser's optional File System Access capability. The portable file-input and download workflow is exercised in Chromium and Firefox. Local recovery is independent of native file handles. Reopening a working copy recreates image URLs and requires renewed permission for project files.

## Output and reference checks

Use **Project package** for one ZIP containing the attached XML documents and eligible loaded images. Every XML file must pass its configured schemas before package download. In-place Save writes only the active document. **Working copy** preserves unfinished or invalid material.

Save, Download and Project package check [supported TEI pointers](docs/js/editor/project-references.js) against the documents included in the check. With a collection, a missing or ambiguous local target blocks output. Without a collection, a missing bare fragment such as `#lost` is advisory, but an explicit link to the same file such as `letter.xml#lost` still blocks output. Use exact filenames: a case-only mismatch with a known file is not a safe match. Opening a folder does not attach its other XML files. The check cannot verify unattached documents, remote targets or editorial correctness.

## Work with the Wenzelsbibel

Open the codex or Bildannotationen.xml. Its project identifier selects the Wenzelsbibel workspace; project manifests can explicitly declare `"workspace": "wenzelsbibel"`. The Wenzelsbibel edition itself works with its own editor in a separate repository, so this workspace is not developed further. The specialized pane supports paired word readings, multilingual apparatus comments, Vulgate verse references, image descriptions, artist attributions, ICONCLASS concepts and shared persons, places and peoples registers.

Attach the companion codex, image annotations or registers under **Linked project documents** for word-range selection, image-zone lookup and reference checks. **Project checks** reports cross-file problems and editorial completeness. **Import PAGE XML** converts selected Transkribus PAGE files, with optional METS ordering, into a separate TEI draft. Switching documents retains their edited source and settings in recovery and Working copy. Reattach a companion when its external source file changes.

The bundled image Schematron is an explicitly authored editorial profile. Its editing phase permits unfinished records; its review phase checks completeness. The original Bilderfassung.sch was unavailable. The [Wenzelsbibel contract and walkthrough](knowledge/frozen/wenzelsbibel-workspace.md) explains the encodings, sources and practical boundaries of the workspace in this repository.

## Preservation and support boundaries

The raw XML string is canonical. The editor applies exact offset splices instead of serializing the whole document tree. With the supported UTF-8 file boundary, including an optional BOM, an unchanged ordinary TEI file round-trips identically; intentional edits preserve unrelated source bytes. Explicit project interchange formats can apply a target projection before output validation.

Source preservation, readable projection and guided editing are separate capabilities. Exact XML remains available for structures without a safe interactive inverse. Witness reading selects explicitly attributed alternatives and identifies missing or ambiguous attestations, omissions and fragment markers. Text outside apparatus entries remains the edition's base text. Witness descriptions and reading attribution can be edited through their forms or exact XML. UTF-16 and conflicting encoding declarations are refused before editing.

Entry forms support TEI dictionary entries and article divisions with the declared entry/article shape. Mixed or ambiguous fields remain available through XML. Batch changes and entry deletion checks cover the active XML document; references in other files require separate review.

Review records retain their history and identify the reviewed source scope. A later change can make that review stale. Schema validation, human review and annotation coverage answer different questions; none establishes scholarly correctness by itself.

<a id="derive-an-editor-for-your-edition"></a>

## Open an edition project

Use the existing project manifest with the generic editor in `docs/`. This workflow requires no code changes or fork.

1. Keep `teicrafter.project.json` at the root of the local edition folder. Keep the TEI and any local resources it references under that root. The [sample letter](docs/data/editor/hsa-7711/README.md) provides a reproducible first project. The [manifest reference](knowledge/frozen/application-data.md#project-manifest) documents the available settings.
2. In a Chromium-based browser with File System Access, choose Load... > Open project folder... and grant access to that folder. Open a document in the Project panel and check its document type and effective schemas before editing.
3. Use Save or Download for schema-checked TEI and Working copy to preserve unfinished edits. Without directory access, use Load... > Open TEI or text... for individual files and Download for output. Opening a file on its own does not load the folder's manifest or its local schema dependencies.

If the manifest cannot express a required interaction, see the [derivation notes](knowledge/frozen/application-derivation.md#forms-of-derivation) for the two observed code adaptations. An upstream merge is an explicit Git operation. A standalone editor maintains its own implementation.

## Optional model assistance and data handling

New from text (LLM) can propose a TEI draft; Propose (AI) can suggest annotations in the current navigation unit. These features share a user-controlled AI toggle. Deterministic editing and starters require no model or key.

Model output is violet and initially unverified. Confirmation records acceptance while retaining responsibility pointers and visible machine origin; rejection removes the proposed construct through the normal mutation path. API keys remain in page memory. Provider calls, authority lookup, remote images and schema fetching have distinct external data flows documented in [SECURITY.md](SECURITY.md).

teiCrafter has no application backend or account system. The browser retains recovery data locally until explicit discard or a complete native save. Working-copy files may contain the complete source and image material, so treat them as project data.

## Development and verification

Use a Git checkout, not a source archive. The build uses the Git index to select runtime assets. Use **Node 24.13.0**, **npm 11.6.2**, and Python with **lxml 5.4.0**, matching the repository's verification setup. `npm run verify` and `npm run evaluate:editorial` check the exact Node and npm versions and stop with any other. For an independent package check, follow the [letter and page index procedure](test/README.md#letter-and-page-index). The unit tests of the editor core run with `npm ci` and `npm run unit` in `core/test/` ([core/README.md](core/README.md)).

```bash
npm ci
npm run dev
```

Open `/editor.html` at the local URL printed by Vite. For direct source inspection, run `python -m http.server 8000 --bind 127.0.0.1 --directory docs` and open `http://127.0.0.1:8000/editor.html`. Browser file capabilities require a secure context such as localhost; opening editor.html through file:// is insufficient. Built-in examples appear on local development hosts.

```bash
npm run verify
npx playwright install chromium firefox
npm run test:e2e
```

The required gate runs Node proofs, the Python harness, JavaScript checking, Biome, Vite and the deployment-asset contract. Playwright tests the built artifact in Chromium and Firefox with the configured Axe checks. Optional real-corpus sweeps use `npm run verify:full-corpus` and require their source material. See [test commands](test/README.md), [evidence policy](knowledge/frozen/application-testing.md) and [manual acceptance](test/acceptance/BROWSER-CHECKS.md).

## Documentation and project history

The local [SZD mapping view](docs/szd-mapping.html) compares recorded rule and Jev proposals against source text and scans. It edits role assignments and exact spans, then opens a page-level draft in the existing editor. Prepare the local files with the [fixture instructions](docs/data/editor/szd-mapping-local/README.md), run `npm run dev`, and open `/szd-mapping.html` on that server. It makes no live model requests and is not included in the production build. GitHub Pages serves it from `docs/` without its local dataset. The [mapping report](reports/szd-mapping-closeout-2026-09-19.md) states the verification and scholarly limits.

Start at the [knowledge index](knowledge/INDEX.md) or follow the [worked examples](knowledge/frozen/application-worked-examples.md). The [project plan](knowledge/plan.md) orders the work on the editor core, and the [application plan](knowledge/frozen/application-plan.md) keeps the open points of the published application. The paused library in `src/` has no application shell and is not required to run `docs/`.

The original prototype was developed in 2023 and presented at FORGE using Hugo Schuchardt correspondence. Digital Humanities Craft maintains the current open-source tool for editorial projects using the Promptotyping method. Project manifests support configuration; the knowledge base supports deeper adaptations through ordinary development or a coding agent. See [project identity and history](knowledge/frozen/application-project.md).

## Contributing

Feedback and concrete editorial workflows are welcome through GitHub issues. Include a minimal shareable example and expected behavior. Discuss larger changes before submitting a pull request, and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through the contact in [SECURITY.md](SECURITY.md).

## Citation

If you use teiCrafter in academic work, please cite:

> Pollin, C., Fischer, F., Sahle, P., Scholger, M., & Vogeler, G. (2025). When it was 2024 -- Generative AI in the Field of Digital Scholarly Editions. *Zeitschrift fuer digitale Geisteswissenschaften*, 10. DOI: [10.17175/2025_008](https://doi.org/10.17175/2025_008)

The original prototype and idea:

> Pollin, C., Steiner, C., & Zach, C. (2023). New Ways of Creating Research Data: Conversion of Unstructured Text to TEI XML Using GPT on the Correspondence of Hugo Schuchardt with a Web Prototype for Prompt Engineering. FORGE 2023, Tuebingen. DOI: [10.5281/zenodo.8425163](https://doi.org/10.5281/zenodo.8425163)

## Licence

Code is [MIT licensed](LICENSE). Vendored libraries, TEI schemas, guidelines and reference material retain their own notices. [Application data](knowledge/frozen/application-data.md#source-material-and-rights) records the source and rights boundaries of the published application, and [data](knowledge/data.md#source-material-and-rights) those of the core; rights-local editions are not automatically redistributable.

This research preview requires editorial verification before scholarly use. Technical tests do not certify the correctness, completeness or fitness of model-generated or manually edited scholarly content.
