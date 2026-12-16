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
- This repository holds the knowledge about an editor core for digital editions and the code of that core, from which the tool of an edition is derived. The editions are tools of their own in repositories of their own, among them szd-teiCrafter and hersch-teiCrafter, and no edition runs in this repository. The Wenzelsbibel editor is a separate product in its own repository. teiCrafter is an independent tool, not a module of EditionCrafter.
- The repository holds three things, and a change names which one it concerns: the editor core under `core/`, the frozen application under `docs/` and the paused library under `src/`. The word "core" means the editor core under `core/`. The folders `src/core/` and `test/core/` belong to the paused library.
- Editor core under `core/`: the product since 2026-12-14 (knowledge/variant-common-core.md, operator decision), and the place where work happens. Its starting state is an unchanged import of the SZD editor at commit `2db102b`, which still contains the Stefan Zweig Digital edition (core/README.md). The requirements with identifiers `TC-...` stand in knowledge/specification.md, the layout, the library layer, the save path and the trust boundaries in knowledge/architecture.md, and the work packages of version 1.0 in knowledge/plan.md. A correction closes with a regression test that failed before the correction. The unit tests run with `npm ci` and `npm run unit` in `core/test/`.
- Fixed decisions of the core (knowledge/variant-common-core.md, section Decisions): saving in every state with a visible working state, no automatic closing of tags, every entry of a schema set runs, no model service is called from the browser, authority lookup is an edition setting that is off by default, and English labels that an edition overrides.
- An edition is one folder with a module that fills named slots. Edition specifics never enter a core file. A place where an edition needs a change of the core is recorded and becomes a slot or a correction of the core (knowledge/architecture.md, section Edition contract).
- Frozen application under `docs/`: GitHub Pages publishes `main:/docs` directly, without a build, so every change to `docs/` on main is live on the public site. The application stays unchanged until version 1.0 of the core replaces it at the public address, and a change needs the operator's yes. Its behaviour follows the specification at revision 6d720a6 and the knowledge documents that name it in their first sentence. Its gates are `npm run verify` and `npm run evaluate:editorial`. Vite builds `dist/` for its tests, and that artifact is not what Pages serves (knowledge/integration.md, "Browser files and deployment").
- Paused library under `src/` (CodeMirror 6, layers core, editor, validate, io, llm, ui): it has no application shell. Its tests are `npm run test:src` (runs `node --test "test/core/*.test.mjs" "test/editor/*.test.mjs" "test/validate/*.test.mjs"`, and Node 22 needs the glob form) and `npm run typecheck:src`. Its runtime assets are in `public/`. Removing `src/` and `public/` is an open decision of the operator.
- Version 1.0 of the core is the release target (knowledge/plan.md). The 0.2.0 scope in `reports/` belongs to the frozen application. package.json stays 0.1.0 until a release.

## Knowledge Base (`knowledge/`)
Function-separated per the Promptotyping convention. After this action layer, read `knowledge/INDEX.md`, the `## Open` section at the beginning of `knowledge/journal.md` and the latest journal decision. Verify the current Git state before relying on a dated observation.

| Document | Read first when |
|----------|-----------------|
| variant-common-core.md | the goal, the completion criteria, the reasons or the decisions of the editor core are in question |
| specification.md | a requirement `TC-...` of the core, the mandatory check or a known deviation of the starting state is at stake (lower sections: the paused library under `src/`) |
| architecture.md | the layout, the library layer, the save path, the edition contract or the trust boundaries of the core are in question (lower sections: the module map of the frozen application and the paused library) |
| plan.md | the next step, how a work package proceeds with the operator, a work package of version 1.0 and its order |
| plan-frozen-application.md | what stays open in the frozen application and the paused library |
| journal.md | received deltas still require verification or integration (its `## Open` section), or how a decision came about |
| journal-archive.md | the full text of a journal entry that the journal holds only in condensed form |
| derivation.md | the edition editors outside this repository, how they came about or the coupling of the frozen application is in question |
| project.md, data.md, integration.md, design.md, testing.md, worked-examples.md | the behaviour, formats, deployment, interface or evidence of the frozen application under `docs/` is in question |
| views.md | the view model of the paused library under `src/` |
| wenzelsbibel.md | the Wenzelsbibel workspace of the frozen application, which the edition's own editor does not use |
| converter-reference.md | building or verifying the SZD Page-JSON to TEI converter |

## Design as Value Source
Before generating or changing UI, read `knowledge/design.md`. Its principles are binding: the AI assists and the human decides (expert-in-the-loop); categorical confidence, not numeric; AI-generated content is always marked in the violet token family (`--color-ai`); design tokens are the single source of truth (live prefix is `--color-*`/`--space-*`/`--font-*`/`--radius-*`, no raw hex in components); label consistency is a rule, not a freedom. The token names bind the frozen application. The core keeps its tokens in `core/docs/css/app.css`.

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
teiCrafter is edited directly. Sibling-repo work (szd-htr, zbz-ocr-tei) goes out as orders and is never edited from here. The edition tools szd-teiCrafter, hersch-teiCrafter and wenzelsbibel-teiCrafter are repositories of their own, and a change of the core reaches them as a new copy of the core. Securing is decoupled from approval: commits to this lane's own paths push to main autonomously, tags and releases stay operator-gated. Research steering (the milestone register, the backlog, the paper material) lives in the operator's private vault, not in this repository.
