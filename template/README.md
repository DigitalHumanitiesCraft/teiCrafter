# Template of an edition repository

This folder holds what an edition project copies besides the core when it builds its editor by the [guide](../guide.md).

- `knowledge/` is the skeleton of the project's knowledge base, copied to `knowledge/` of the edition repository and filled with the people of the project. Each document holds the questions to answer.
- `edition/authorities.js` holds the search in the GND and in Wikidata, copied into `docs/edition/` where a register keeps their identifiers. Its head comment shows the slots.
- `example/knowledge/` is the same skeleton filled for the example poem in `docs/data/wordsworth-song.tei.xml`, as a model and never for copying.

The documents follow the [convention for Promptotyping Documents](https://dhcraft.org/Promptotyping/templates/convention.md). `knowledge/annotation.md` is read by a check, so its headings and field names stay as they are.

## Instructions for agents in the edition repository

The edition repository carries an `AGENTS.md` at its root. It starts with the lines below, and the project adds what only it needs. A `CLAUDE.md` beside it holds the line `@AGENTS.md`.

```markdown
# Agent instructions

This repository holds the editor of one TEI edition, built on the teiCrafter core.

- `docs/core/` is a copy of the teiCrafter core and is never changed here. A need the edition folder
  cannot express is reported to teiCrafter as an issue with a short TEI example.
- The edition is adapted only in `docs/edition/` and `docs/data/`. A slot left out of
  `docs/edition/edition.js` switches its feature off, except `otherElements` and `newDocument`,
  which are on unless set to `false`, and `xmlView.completeEndTags`, which keeps end tags completed. The slots stand in `docs/core/edition.schema.json`.
- `knowledge/annotation.md` is the source of the registry in `docs/edition/`. Change both in the same
  commit, and run the check of the edition afterwards.
- People of the project decide what is marked and how. The agent proposes entries from real passages of
  the sources and looks up each element in the TEI Guidelines.
- `docs/` is served publicly when GitHub Pages is switched on. A document goes into `docs/data/` only
  when its rights permit publication, with source and rights in `docs/data/NOTICE.md`.
- Saving must change only what a person edited. A diff that shows any other change is reported to
  teiCrafter.
- A newer core replaces `docs/core/` as a whole, followed by the check of the edition. Both run
  from a clone of teiCrafter: `node tools/update-core.mjs PATH/TO/THIS-REPOSITORY` takes over the
  newer core and stops on a changed core file, and `node tools/check-edition.mjs PATH/TO/THIS-REPOSITORY`
  checks the edition and exits with 1 on a problem.
- `docs/edition/` and `docs/data/` keep a `.gitattributes` with `* -text`, so Git converts no line ending.
```
