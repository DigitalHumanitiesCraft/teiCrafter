# teiCrafter: Project Instructions

## Language and Style
- No emojis. Never in outputs, files, or commit messages.
- No em dashes or en dashes as punctuation; use commas, colons, or parentheses.
- All code and documentation in English. The core ships its interface texts in English and German.
- Code comments: compact, descriptive, plain English, only where the code cannot speak for itself. State the constraint or intent, not implementation history; no dates, decision references, or restoration instructions (that context belongs in knowledge/journal.md).
- UI and public-facing text (landing, About, README, tooltips, status lines): descriptive and factual, written for researchers. Full sentences that state what the tool does and what a property concretely means; no slogans, no marketing claims, no metaphors, no undefined shorthand ("by construction", "proof harness"). A property that cannot be explained where it is claimed, or linked to its explanation, is left out. Do not present a current configuration as identity (e.g. "no LLM" while LLM features are planned).
- Knowledge documents follow the Promptotyping Documents convention: standard Markdown with YAML frontmatter (title, project, method, template, status, created, updated; plus topics, language, related). The version policy is owned by [INDEX.md](knowledge/INDEX.md#documentation-maintenance).
- Knowledge documents describe patterns, decisions, constraints and mechanisms, not incidental surface details the artifact shows on sight: those go stale on trivial change and carry no decision. Test and proof counts do not belong in any knowledge document, testing.md included; the test run is their only source of record. Concreteness stays where it is the document's function (formats in data.md, the module map in architecture.md, the registers). A load-bearing figure lives in exactly one owning document, and every other mention links to it.
- Knowledge documents describe the current state only: no narrative of what a document previously carried, what moved where, or what no longer exists. History belongs in journal.md and in git. Dated decision provenance is kept only where it is the document's function: journal.md, the fixed decisions in project.md and the decision record variant-common-core.md.

## Project
- This repository holds the knowledge about an editor core for TEI editions and the code of that core, which is to become the code from which the tool of an edition is derived (knowledge/project.md). The core knows no genre. A project chooses the TEI elements and attributes it needs, and nothing else appears in its editor. Editions are tools in repositories of their own, and no edition runs here. Only szd-teiCrafter takes over the core before version 1.0. The Wenzelsbibel editor is a separate product, and the Hersch edition follows after version 1.0 by agreement with its team. teiCrafter is an independent tool, not a module of EditionCrafter.
- Layout (knowledge/architecture.md): `docs/` is the runnable editor, static files without a build step, with `index.html`, `core/` (never changed by a project), `edition/` (the project's only folder of adaptation) and `data/` (its documents). Here `docs/edition/` and `docs/data/` hold a small poem edition as the example. `test/` holds the checks and `test/editions/szd/`, the SZD edition as the larger test edition until szd-teiCrafter runs on the core. `tools/` holds the document index, the manifest of hashes, the checks and the fidelity comparison. "Core" means `docs/core/`.
- The core began as the SZD editor at commit `2db102b`. Its fixed decisions stand in knowledge/project.md and bind every change. A correction closes with a regression test that failed before the correction. The checks live in `test/` (knowledge/testing.md).
- An edition is one folder with a module that fills named slots. Edition specifics never enter a core file. A place where an edition needs a change of the core is recorded and becomes a slot or a correction of the core (knowledge/derivation.md).
- GitHub Pages publishes `main:/docs` directly, so every change to `docs/` on main is live on the public site. The frozen application and the paused library left the current state with version 0.2.0 and stay in Git history, last whole at commit `0c0922a`. Until the operator gives the push that replaces the public page with the poem editor, a push that changes `docs/` needs the operator's yes.
- Version 1.0 of the core is the finished, fully tested and stable version (knowledge/project.md). Versions below 1.0 are working states numbered as they are finished, by Semantic Versioning with one of the words built, reviewed or validated, and no feature is planned for a 0.x version. The next is 0.2.0, the first working state from which a project builds its editor (knowledge/plan.md). The older 0.2.0 scope in `reports/` belonged to the frozen application and no longer applies.

## Knowledge Base (`knowledge/`)
Function-separated per the Promptotyping convention. After this action layer, read `knowledge/INDEX.md`, the `## Open` section at the beginning of `knowledge/journal.md` and the latest journal entry. Verify the current Git state before relying on a dated observation. The top level describes the core. `knowledge/frozen/` describes the frozen application and the paused library, whose code is read at commit `0c0922a`.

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
| frozen/ (see INDEX.md) | the frozen application, the paused library or the Wenzelsbibel workspace of the frozen application, all at commit `0c0922a` |
| converter-reference.md | building or verifying the SZD Page-JSON to TEI converter |

## Design as Value Source
Before generating or changing UI, read `knowledge/design.md`, whose design attitude lists the principles that bind the core. The core keeps its tokens in `docs/core/css/app.css`.

## Knowledge Maintenance
At the end of a session with code changes, update the affected knowledge documents: architecture.md for component, data-flow or implementation-status changes; specification.md for requirement changes and resolved open decisions; data.md, design.md or testing.md where formats, the interface or the checks changed; and journal.md for an entry and any new decisions. A journal entry records the trigger, the decision and the reason in a few sentences, with no test counts, no implementation detail and no file-by-file lists. Lessons worth keeping are part of the reason. One function per document; cross-link via `related:` and links rather than repeat.

## Handoff and re-entry
The `## Open` section at the beginning of `knowledge/journal.md` is the permanent process inbox for received deltas awaiting integration. Keep it even when empty; the canonical empty text is `Nothing open.`. Each open item carries `Received`, `Source`, `Target` and `Context`. Verify the source and destination, integrate durable content into its owning document, record the outcome in a journal entry, then remove the processed item from `## Open`. Release requirements remain in the release scope catalogue.

Use Git, the owning knowledge documents and dated verification reports for re-entry. Create a dated exceptional handoff under `handoffs/` only when necessary context cannot be recovered from those sources. Historical snapshots in `reports/` retain their original evidence boundary. Do not create a session dump that repeats the knowledge base.

## Working model (lane protocol)
teiCrafter is edited directly. Sibling-repo work (szd-htr, zbz-ocr-tei) goes out as orders and is never edited from here. The edition tools are repositories of their own. szd-teiCrafter takes over the core and receives a change of it as a new copy of the core. hersch-teiCrafter follows after version 1.0 by agreement with its team, and wenzelsbibel-teiCrafter is a separate product that does not take over the core. Securing is decoupled from approval: commits to this lane's own paths push to main autonomously, tags and releases stay operator-gated. Research steering (the milestone register, the backlog, the paper material) lives in the operator's private vault, not in this repository.
