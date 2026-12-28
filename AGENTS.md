# Agent instructions

This repository holds the teiCrafter editor core under `docs/core/` and the knowledge about it under `knowledge/`. Start at [knowledge/INDEX.md](knowledge/INDEX.md), then the `## Open` section at the beginning of [knowledge/journal.md](knowledge/journal.md) and its newest entry, and check the Git state before relying on a dated observation. A person who wants an editor for their own edition is served by [guide.md](guide.md), beginning with the section on how the agent works with them, and by [template/](template/README.md). The rest of this file is for work on teiCrafter itself.

## Boundary of core and edition

- `docs/core/` knows no edition, holding, authority service of one project or genre. Edition specifics never enter a core file. A place where an edition needs a change of the core is recorded and becomes a slot or a correction of the core ([derivation](knowledge/derivation.md#feedback-into-the-core)).
- An edition is the folder `docs/edition/` with the documents in `docs/data/`. Here they hold the example edition, and `test/editions/szd/` holds the Stefan Zweig Digital edition as the larger test edition. Editions are tools in repositories of their own, and these two serve here only as example and test.
- Only `docs/core/js/boot.js` imports `edition/edition.js`. It checks the slots against `docs/core/edition.schema.json` and shows each problem with slot, reason and hint before the editor starts. Workers receive the rules of the edition as data in a message.
- `npm run unit` fails when a file of `docs/core/` differs from `docs/core/MANIFEST.sha256` or when the boundary is broken (`tools/check-structure.mjs`). After a change of the core, renew the list with `node tools/core-manifest.mjs --write`.

## Slot contract

- An edition is the default export of `docs/edition/edition.js`. Each property is a slot, described in `docs/core/edition.schema.json`. A slot that is absent switches its feature off, except `otherElements` and `newDocument`, which are on unless set to `false`, and `xmlView.completeEndTags`, which keeps end tags completed unless set to `false`.
- A slot takes data where data suffice and a pure function where a transformation is needed. A slot marked `x-function` takes such a function.
- The registry `docs/edition/actions.json` describes a kind of mark by `element` and optional `fixed` attribute values, with one rule per attribute (`name`, `label`, `kind`, `values`, `registers`, `authorities`, `required`, `ask`) and `requireOne` groups. `wraps: false` makes it describe only elements the text already holds. `docs/core/js/actions.js` refuses an unknown key. What a rule leaves out, the kind of value, one value or several, the allowed values and the description, `docs/core/js/schema.js` takes from the RELAX NG schema of the edition ([architecture](knowledge/architecture.md#attribute-rule-and-value-editor)).
- A change of `edition.schema.json`, of the registry form or of the meaning of a slot is a change of the edition contract and stands apart in [CHANGELOG.md](CHANGELOG.md).

## Commands

Run from the root after `npm ci`. Python with `lxml` is needed for the fidelity comparison, and `npx playwright install chromium` for the browser cases.

| Command | What it does |
| --- | --- |
| `npm run unit` | Unit tests, hash list and boundary of the core |
| `npm run browser` | Browser cases in Chromium, one file at a time. Never run it beside another full run |
| `npm run fidelity` | Independent comparison of an unedited save with the bytes of the file, and its own tests |
| `npm run check` | The three above in order |
| `npm run size` | Measures editor behaviour on growing documents (`test/size-check.mjs`, source of TC-NFR-04) |
| `node tools/core-manifest.mjs [DIR \| --write]` | Checks a core folder against its hash list, or writes the list |
| `node test/serve.mjs [--edition DIR \| --pages] [--port N]` | Serves `docs/core/` of this checkout with `edition/` and `data/` of `DIR` (default `docs/`) on `127.0.0.1:8000`. At `/` stands the `index.html` of `DIR` where it loads `core/js/boot.js`, otherwise `docs/editor.html`, which `/editor.html` always serves. With `--pages` `/` is the public start page |
| `node test/predecessor.mjs DIR` | Compares scripted edits with the SZD editor in the clone `DIR` ([testing](knowledge/testing.md#predecessor-comparison)) |
| `node tools/letter-table.mjs FILE EDITION_JS` | Learns a table for `words.normalised.letters` from a document and measures it |
| `node test/try-store.mjs github OWNER/NAME BRANCH` or `gitlab GROUP/NAME BRANCH https://ADDRESS` | Writes example texts into a new folder of a real repository, as several persons handing in. Only on a repository made for it, after its owner agreed |
| `node tools/check-edition.mjs [DIR] [--annotation FILE] [--require-annotation]` | Checks an edition repository or folder: core, slots, registry against schema and annotation document, template of a new document, document index. Exit code 1 on a problem |
| `node tools/check-proposals.mjs EDITION DOCUMENT PROPOSALS` | Checks a proposal file against a saved document in the order of the editor. Exit code 1 where a proposal needs attention |
| `npm run edition` | The same check for the example edition under `docs/` with `template/example/knowledge/annotation.md` |
| `node tools/update-core.mjs TARGET [--dry-run]` | Replaces `docs/core/` of an edition repository by this core, and stops on a changed, missing or added core file |

## Rules

- The fixed decisions in [knowledge/project.md](knowledge/project.md#fixed-decisions) and the requirements in [knowledge/specification.md](knowledge/specification.md) bind every change, above all TC-FID-*, TC-SAV-* and TC-SEC-*. Bytes, saving, trust boundaries and time limits change only by a decision recorded there.
- A correction closes with a regression test that failed before the correction ([testing](knowledge/testing.md)).
- Before generating or changing the interface, read [knowledge/design.md](knowledge/design.md). The tokens live in `docs/core/css/app.css`. The core ships its interface texts in English and German.
- No new dependency, no runtime CDN, no framework, no build step for `docs/`.

## Work package procedure

The operator lets the session carry out the work with subagents. Work on different files runs side by side, work on the same files follows in order, and the session stops only for a decision that lies with the operator.

1. The brief names the requirements and the test that will fail.
2. The test is written and shown to fail on the present state.
3. The correction follows, the test passes, and the tests under `test/` run as a whole.
4. The session runs the tests itself and reads the change. A reader with a fresh context, who receives the change and the requirements without the builder's report, examines every change of where or when the editor writes, because in milestone 1 the builder's tests passed while such a reader found regressions in the callers.
5. Where something visible changes, the session exercises it in the browser at a local address.
6. The session writes the knowledge documents, commits and reports what changed, the evidence and what was not checked.

A finding that contradicts the specification or the architecture is written into that document before the code follows.

## Versions, issues and commits

- Versions follow Semantic Versioning, and each has a section in [CHANGELOG.md](CHANGELOG.md) with its review state, built, reviewed or validated. Below 1.0 a new ability or a change of the edition contract raises the second number, and a correction alone raises the third ([project](knowledge/project.md#completion-of-version-10)).
- A released number names one state of the core. The first commit that changes `docs/core/` after a release sets the next number with the ending `-dev`, as `0.5.0-dev`, in `docs/core/VERSION.json` and `package.json`, and opens the section Unreleased in the changelog. A later change that needs a higher number raises it before the release. README and CITATION.cff keep naming the released version until the next release. `test/unit/version.test.mjs` compares these places, and once the tag of a version exists, it compares the hash list of the core with the one of the tag.
- A commit of its own with the message `Release X.Y.Z` sets the number in all places and dates the section of the changelog. It is pushed when `npm run check` passes. Once the workflow is green on that commit, the operator sets the tag `vX.Y.Z` and the release, below 1.0 as a pre-release with the review state.
- A planned change of the core is an issue, and the milestone of the issue is the version it is meant for. The commit that completes it names it, as `Fixes #12`. A commit without an issue is fine for corrections of texts and for maintenance. The journal records decisions with their reasons and does not repeat the issue list.
- Issues, commit messages and every commit that is pushed are public. Details of a private edition are stated generally before they are committed, because a later correction leaves them in the history.

## Before a push

- GitHub Pages publishes `main:/docs` directly, so every change to `docs/` on main is public at once.
- Research data whose licence does not permit redistribution stays out of the repository. Every folder of documents carries a `NOTICE.md` with source and rights, and no file under `docs/` may hold material whose rights are unresolved.
- The frozen application and the paused library left the current state with version 0.2.0. They stay in Git history, last whole at commit `0c0922a`, and the [index](knowledge/INDEX.md#frozen-application-and-paused-library) names where their documents are read.

## Writing

- No emojis, and no em or en dash as punctuation, in files, outputs and commit messages.
- Code, comments, documentation and commit messages are in English. Commit messages are imperative and state what and, where not obvious, why.
- Comments are compact and plain and stand only where the code cannot speak for itself. They state the constraint or intent, with no implementation history, dates, decision references or restoration instructions, which belong in `knowledge/journal.md`.
- Interface and public text (start page, README, tooltips, status lines) is factual and written for researchers, in full sentences that state what the tool does and what a property concretely means. No slogans, marketing claims, metaphors or undefined shorthand. A property that cannot be explained where it is claimed, or linked to its explanation, is left out. A current configuration is not presented as identity.

## Knowledge base

- Documents in `knowledge/` follow the convention for Promptotyping Documents, standard Markdown with YAML frontmatter (title, project, method, template, status, created, updated, and topics, language, related). [INDEX.md](knowledge/INDEX.md#documentation-maintenance) owns the version of the shared documentation schema.
- They describe patterns, decisions, constraints and mechanisms, and leave out surface details the artefact shows on sight. Test and proof counts appear in no knowledge document, since the test run is their only record. A figure that matters lives in exactly one owning document, and every other mention links to it.
- They describe the current state only. History belongs in `journal.md` and in Git, and dated provenance of decisions only where it is the document's function, in the journal, the fixed decisions of `project.md` and the decision record `variant-common-core.md`.
- After a session with code changes, update the affected documents.
  - architecture for components, data flow and implementation state
  - specification for requirements and resolved open decisions
  - data, design or testing where formats, the interface or the checks changed
  - journal with an entry

  A journal entry records trigger, decision and reason in a few sentences, without test counts, implementation detail or lists of files. One function per document, cross-linked through `related:` and links instead of repetition.
- The `## Open` section at the beginning of `journal.md` is the inbox for received deltas. It stays when empty, with the text `Nothing open.`, and each item carries `Received`, `Source`, `Target` and `Context`. Verify source and destination, integrate durable content into its owning document, record the outcome in a journal entry, then remove the item.
- Re-entry uses Git, the owning documents and dated reports. A dated handoff under `handoffs/` is written only when necessary context cannot be recovered from those, and no session dump repeats the knowledge base. Reports in `reports/` keep their original evidence boundary.
