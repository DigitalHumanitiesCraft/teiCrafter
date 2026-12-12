# teiCrafter: Project Instructions

## Language and Style
- No emojis. Never in outputs, files, or commit messages.
- No em dashes or en dashes as punctuation; use commas, colons, or parentheses.
- All code, UI text, and documentation in English.
- Code comments: compact, descriptive, plain English, only where the code cannot speak for itself. State the constraint or intent, not implementation history; no dates, decision references, or restoration instructions (that context belongs in knowledge/journal.md).
- UI and public-facing text (landing, About, README, tooltips, status lines): descriptive and factual, written for researchers. Full sentences that state what the tool does and what a property concretely means; no slogans, no marketing claims, no metaphors, no undefined shorthand ("by construction", "proof harness"). A property that cannot be explained where it is claimed, or linked to its explanation, is left out. Do not present a current configuration as identity (e.g. "no LLM" while LLM features are planned).
- Knowledge documents follow the Promptotyping Documents convention: standard Markdown with YAML frontmatter (title, project, method, template, status, created, updated; plus topics, language, related; version follows Knowledge Maintenance below). This replaces the former "no frontmatter" rule.
- Knowledge documents describe patterns, decisions, constraints and mechanisms, not incidental surface details the artifact shows on sight (a count of cards, an enumeration of visible sections): those go stale on trivial change and carry no decision. Test and proof counts in particular do not belong in any knowledge document (not even testing.md, whose proof table states what each proof asserts and shows a qualitative result, not an N/N integer); the test run is their only source of record. Concreteness stays where it is the document's function (formats in data.md, the module map in architecture.md, the registers). A figure that is genuinely load-bearing lives in exactly one owning document; every other mention cross-links rather than restates it.
- Knowledge documents describe the current state only: no narrative of what a document previously carried, what moved where, or what no longer exists. History belongs in journal.md and in git. Dated decision provenance is kept only where it is the document's function: journal.md and the Key Decisions in specification.md.

## Project
- Direction since 2026-11-05: the legacy application under `docs/` is developed as the product, and the source-first rebuild is paused (knowledge/plan.md, operator decision). `src/` is a tested core library for a source-first editor (CodeMirror 6; create TEI from plain text, edit, read) without an application shell; its code stays in `src/` (layers core, editor, validate, io, llm, ui; see knowledge/architecture.md "Source-first core under `src/`"). Since 2026-10-10 the legacy application under `docs/` is also the derivable base for project-specific versions, derived either as a Git fork that merges the base (wenzelsbibel-teiCrafter) or as a standalone editor with one source configuration (szd-teiCrafter), see knowledge/derivation.md; changes to `docs/js/` keep generic mechanisms generic and project specifics in project folders, and `npm run verify` is the gate for the base. Runtime assets of the published application live in `docs/`, with identical copies in `public/` for `src/`. The view model (a source level and a hidden-markup text level on one `EditorState`) is in knowledge/views.md. Tests for `src/`: `npm run test:src` (runs `node --test "test/core/*.test.mjs" "test/editor/*.test.mjs" "test/validate/*.test.mjs"`; Node 22 needs the glob form) and `npm run typecheck:src`. The dormant rebuild steps are in knowledge/plan.md. The points below describe the editor in `docs/`, which is the published product.
- A browser-based editor that preserves UTF-8 TEI outside deliberate edits. Unsupported encodings are rejected before editing. Open an existing source, navigate by the structures it actually encodes (for example pages, entries, speech turns, corpus members, surfaces, source documents or sections), correct encoded `<w>`/`<pc>` tokens and exact text runs according to each local cell, then save the canonical XML byte-faithfully outside the deliberate edits. The core is a generic, offset-true reader (raw string canonical, edits are offset splices, `serialize()` byte-identical).
- Projects are folders with a declarative `teicrafter.project.json`. One project holds several document types, and the allowed markup binds to the type (`documentTypes` + the `files` map; project-level `markup` is the default, PID detection the fallback for bare files). "Open project folder" uses a once-granted File System Access directory handle (decision: not OPFS), Chromium-only; its `.xml`/`.txt`/`.md` files appear in the Project panel. Plaintext (`.txt`/`.md`) opens as a deterministic line-level draft (transport, never AI-marked; a `|N|` token becomes a page break), from the project panel or directly via picker/drop; in a project a successful first save creates the `.xml` next to the source, session checkpoints preserve drafts and existing documents, including staged inline/XML/metadata edits and loaded image bytes. First Save refuses a filename collision when a collection is attached or renaming would compromise a self-link. See [output checks](knowledge/architecture.md#output-and-file-operations). Separate from the LLM on-ramp.
- An optional LLM on-ramp ("New from text (LLM)") drafts an initial TEI from plaintext into the same editor, marked machine-generated and unreviewed (violet). The model assists; the human decides. Behind `FEATURES.llmOnRamp` (a build default plus a per-user toggle); AI off is a fully deterministic editor and the code stays in place.
- Real cases: Wenzelsbibel (word-level), Jeanne Hersch / zbz-ocr-tei (line-level), Stefan Zweig / szd-htr (catalog TEI + Page-JSON, needs conversion first).
- Client-only: source lives in `docs/`, and GitHub Pages publishes `main:/docs` directly, without a build, so every change to `docs/` on main is live on the public site. Vite builds `dist/` for the tests and the checks workflow uploads it as an artifact, but that artifact is not what Pages serves; knowledge/integration.md ("Browser files and deployment") owns the deployment facts. The browser runtime has no backend dependency. The built-in examples (landing cards, Load... entries, `#example` deep link) show on local development hosts (`FEATURES.examples`); the public deployment offers only the examples listed in `FEATURES.publicExamples`, whose data may be redistributed (the SZD letter `o_szd.1079`).
- An independent tool, not a module of EditionCrafter.
- Deterministic starters, file input and model-assisted drafts land in one editor. Read-only mode blocks mutation paths. Accepted AI proposals retain their origin and receive a separate acceptance marker.
- The target release is 0.2.0, while package.json remains 0.1.0 until release acceptance. Read [reports/README.md](reports/README.md) for current verification and remaining scope. Starter templates do not imply complete genre-specific workspaces.

## Knowledge Base (`knowledge/`)
Function-separated per the Promptotyping convention. After this action layer, read `knowledge/INDEX.md`, the `## Open` section at the beginning of `knowledge/journal.md` and the latest journal decision. Verify the current Git state before relying on a dated observation.

| Document | Read first when |
|----------|-----------------|
| project.md | positioning or identity is unclear |
| data.md | formats or the plaintext ingest conventions or test material are in question |
| specification.md | a requirement, a decision, or an acceptance scenario of the source-first core under `src/` is at stake (the base under `docs/` follows the specification at revision 6d720a6 linked there) |
| architecture.md | components, data flow, the engine reading contract, the module map, or implementation status |
| design.md | UI, visual, or interaction work (the aesthetic value source) |
| views.md | the surfaces of the source-first editor, the prototype comparison behind them or what carries over from it |
| testing.md | the test approach, the acceptance method, engine proofs, or the harness is in question |
| journal.md | received deltas still require verification or integration (its `## Open` section), or how a decision came about |
| plan.md | what is planned for the base and the source-first rebuild, and in which order |
| integration.md | working across the sibling projects: cross-project data flow or the tool boundary |
| derivation.md | a derived project version, its inherited invariants, the base coupling it meets or the case register is in question |
| converter-reference.md | building or verifying the SZD Page-JSON to TEI converter |
| worked-examples.md | the SZD or ZBZ object taken end-to-end in the editor is in question |
| wenzelsbibel.md | Wenzelsbibel authoring, image annotations, shared registers, Bible references or PAGE XML import |

## Design as Value Source
Before generating or changing UI, read `knowledge/design.md`. Its principles are binding: the AI assists and the human decides (expert-in-the-loop); categorical confidence, not numeric; AI-generated content is always marked in the violet token family (`--color-ai`); design tokens are the single source of truth (live prefix is `--color-*`/`--space-*`/`--font-*`/`--radius-*`, no raw hex in components); label consistency is a rule, not a freedom.

## Knowledge Maintenance
At the end of a session with code changes, update the affected knowledge documents:
1. `architecture.md` for component, data-flow, or implementation-status changes.
2. `journal.md` for a session entry and any new decisions. Journal style: an entry records the trigger, the decision and the reason, in a few sentences; no proof numbers or test counts (dated run reports carry them), no implementation detail (architecture.md carries it), no file-by-file lists. Lessons worth keeping are part of the reason.
3. `specification.md` for new decisions, resolved open questions, or requirement changes.
4. `design.md` only if the visual or interaction layer changed.

The documentation version policy is owned by [INDEX.md](knowledge/INDEX.md#documentation-maintenance). Follow it when changing knowledge documents. Distill: one function per document, cross-link via `related:` rather than repeat.

## Handoff and re-entry
The `## Open` section at the beginning of `knowledge/journal.md` is the permanent process inbox for received deltas awaiting integration. Keep it even when empty; the canonical empty text is `Nothing open.`. Each open item carries `Received`, `Source`, `Target` and `Context`. Verify the source and destination, integrate durable content into its owning document, record the outcome in a journal entry, then remove the processed item from `## Open`. Release requirements remain in the release scope catalogue.

Use Git, the owning knowledge documents and dated verification reports for normal session re-entry. Create a dated exceptional handoff under `handoffs/` only when necessary context cannot be recovered from those sources. Historical snapshots in `reports/` retain their original evidence boundary. Do not create a session dump to repeat the maintained knowledge base.

## Working model (lane protocol)
teiCrafter is edited directly. Sibling-repo work (szd-htr, zbz-ocr-tei) goes out as orders and is never edited from here. Securing is decoupled from approval: commits to this lane's own paths push to main autonomously, tags and releases stay operator-gated. Research steering (the milestone register, the backlog, the paper material) lives in the operator's private vault, not in this repository.
