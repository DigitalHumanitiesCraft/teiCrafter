# teiCrafter: Project Instructions

## Language and Style
- No emojis. Never in outputs, files, or commit messages.
- No em dashes or en dashes as punctuation; use commas, colons, or parentheses.
- All code, UI text, and documentation in English.
- Code comments: compact, descriptive, plain English, only where the code cannot speak for itself. State the constraint or intent, not implementation history; no dates, decision references, or restoration instructions (that context belongs in knowledge/journal.md).
- UI and public-facing text (landing, About, README, tooltips, status lines): descriptive and factual, written for researchers. Full sentences that state what the tool does and what a property concretely means; no slogans, no marketing claims, no metaphors, no undefined shorthand ("by construction", "proof harness"). A property that cannot be explained where it is claimed, or linked to its explanation, is left out. Do not present a current configuration as identity (e.g. "no LLM" while LLM features are planned).
- Knowledge documents follow the Promptotyping Documents convention: standard Markdown with YAML frontmatter (title, project, method, template, status, created, updated; plus topics, language, related). The version policy is owned by [INDEX.md](knowledge/INDEX.md#documentation-maintenance).
- Knowledge documents describe patterns, decisions, constraints and mechanisms, not incidental surface details the artifact shows on sight: those go stale on trivial change and carry no decision. Test and proof counts do not belong in any knowledge document, testing.md included; the test run is their only source of record. Concreteness stays where it is the document's function (formats in data.md, the module map in architecture.md, the registers). A load-bearing figure lives in exactly one owning document, and every other mention links to it.
- Knowledge documents describe the current state only: no narrative of what a document previously carried, what moved where, or what no longer exists. History belongs in journal.md and in git. Dated decision provenance is kept only where it is the document's function: journal.md, the fixed decisions in project.md and the decision record variant-common-core.md.

## Project
- This repository holds the knowledge about an editor core for TEI editions and the code of that core, from which the tool of an edition is derived (knowledge/project.md). Editions are tools in repositories of their own, among them szd-teiCrafter and hersch-teiCrafter; no edition runs here. The Wenzelsbibel editor is a separate product. teiCrafter is an independent tool, not a module of EditionCrafter.
- The repository holds three things, and a change names which one it concerns: the editor core under `core/`, the frozen application under `docs/` and the paused library under `src/`. "Core" means the editor core under `core/`; `src/core/` and `test/core/` belong to the paused library.
- Editor core under `core/`: the product since 2026-12-14 and the place where work happens. Its starting state is the SZD editor at commit `2db102b`, which still contains the Stefan Zweig Digital edition (core/README.md). Its fixed decisions stand in knowledge/project.md and bind every change. A correction closes with a regression test that failed before the correction. The checks run in `core/test/` (`npm ci`, then `npm run unit`, `npm run browser`, `npm run fidelity`).
- An edition is one folder with a module that fills named slots. Edition specifics never enter a core file. A place where an edition needs a change of the core is recorded and becomes a slot or a correction of the core (knowledge/derivation.md).
- Frozen application under `docs/`: GitHub Pages publishes `main:/docs` directly, without a build, so every change to `docs/` on main is live on the public site. It stays unchanged until version 1.0 of the core replaces it at the public address, and a change needs the operator's yes. Its behaviour follows the specification at revision 6d720a6 and the documents under knowledge/frozen/. Its gates are `npm run verify` and `npm run evaluate:editorial`. Vite builds `dist/` for its tests, and that artifact is not what Pages serves.
- Paused library under `src/` (CodeMirror 6, layers core, editor, validate, io, llm, ui): no application shell. Its tests are `npm run test:src` (runs `node --test "test/core/*.test.mjs" "test/editor/*.test.mjs" "test/validate/*.test.mjs"`, and Node 22 needs the glob form) and `npm run typecheck:src`. Its runtime assets are in `public/`. Removing `src/` and `public/` is an open decision of the operator.
- Version 1.0 of the core is the release target (knowledge/plan.md). The 0.2.0 scope in `reports/` belongs to the frozen application. package.json stays 0.1.0 until a release.

## Knowledge Base (`knowledge/`)
Function-separated per the Promptotyping convention. After this action layer, read `knowledge/INDEX.md`, the `## Open` section at the beginning of `knowledge/journal.md` and the latest journal entry. Verify the current Git state before relying on a dated observation. The top level describes the core; `knowledge/frozen/` describes the frozen application and the paused library.

| Document | Read first when |
|----------|-----------------|
| project.md | the purpose, breadth, proofs of version 1.0, uses, public page or a fixed decision of the core is in question |
| specification.md | a requirement `TC-...`, the mandatory check, an open decision or a known deviation of the starting state is at stake |
| architecture.md | the layout, library layer, editor state, save path, edition contract, workers or trust boundaries of the core |
| data.md | a format the core reads or writes |
| design.md | the interface of the core, or what the operator asked of it |
| testing.md | what the checks of the core show today, or where the tests go |
| derivation.md | setting up an edition, the feedback path into the core, the trial editions or the observed derivations |
| plan.md | the next step, how a work package proceeds with the operator, a work package and its order |
| variant-common-core.md | why the product changed to the core, the alternatives and what was given up |
| journal.md, journal-archive.md | something is open, or how a decision came about |
| frozen/ (see INDEX.md) | the frozen application under `docs/`, the paused library under `src/`, or the Wenzelsbibel workspace of the frozen application |
| converter-reference.md | building or verifying the SZD Page-JSON to TEI converter |

## Design as Value Source
Before generating or changing UI, read `knowledge/design.md` for the core, whose design attitude lists the principles that bind it, and `knowledge/frozen/application-design.md` for the frozen application. For the frozen application these principles are binding: the AI assists and the human decides (expert-in-the-loop); categorical confidence, not numeric; AI-generated content is always marked in the violet token family; design tokens are the single source of truth, with no raw hex in components; label consistency is a rule, not a freedom. The token names `--color-*`/`--space-*`/`--font-*`/`--radius-*` and `--color-ai` bind the frozen application. The core keeps its tokens in `core/docs/css/app.css`.

## Knowledge Maintenance
At the end of a session with code changes, update the affected knowledge documents: architecture.md for component, data-flow or implementation-status changes; specification.md for requirement changes and resolved open decisions; data.md, design.md or testing.md where formats, the interface or the checks changed; and journal.md for an entry and any new decisions. A journal entry records the trigger, the decision and the reason in a few sentences, with no test counts, no implementation detail and no file-by-file lists. Lessons worth keeping are part of the reason. One function per document; cross-link via `related:` and links rather than repeat.

## Handoff and re-entry
The `## Open` section at the beginning of `knowledge/journal.md` is the permanent process inbox for received deltas awaiting integration. Keep it even when empty; the canonical empty text is `Nothing open.`. Each open item carries `Received`, `Source`, `Target` and `Context`. Verify the source and destination, integrate durable content into its owning document, record the outcome in a journal entry, then remove the processed item from `## Open`. Release requirements remain in the release scope catalogue.

Use Git, the owning knowledge documents and dated verification reports for re-entry. Create a dated exceptional handoff under `handoffs/` only when necessary context cannot be recovered from those sources. Historical snapshots in `reports/` retain their original evidence boundary. Do not create a session dump that repeats the knowledge base.

## Working model (lane protocol)
teiCrafter is edited directly. Sibling-repo work (szd-htr, zbz-ocr-tei) goes out as orders and is never edited from here. The edition tools szd-teiCrafter, hersch-teiCrafter and wenzelsbibel-teiCrafter are repositories of their own, and a change of the core reaches them as a new copy of the core. Securing is decoupled from approval: commits to this lane's own paths push to main autonomously, tags and releases stay operator-gated. Research steering (the milestone register, the backlog, the paper material) lives in the operator's private vault, not in this repository.
