---
title: Annotation
project:
  name: [Project name]
  repository: [Repository URL]
status: draft
language: en
created: [YYYY-MM-DD]
updated: [YYYY-MM-DD]
authors: [People responsible for the content]
generated-with: [Harness (LLM), if an LLM helped]
method:
  name: Promptotyping
  url: https://dhcraft.org/Promptotyping/
template:
  name: Domain knowledge template
  version: 0.3
  url: https://dhcraft.org/Promptotyping/templates/domain-knowledge.md
knowledge-sources:
  standards:
    TEI P5 Guidelines 4.11.0: https://tei-c.org/Vault/P5/4.11.0/doc/tei-p5-doc/en/html/
related: [sources, decisions]
---

# Annotation

This document states which TEI elements and attributes the edition marks, what each means in these texts and where its borders lie, and `docs/edition/` is set up from it. A check reads it without any library, so its form is fixed. The section `## Practice` holds the four headings `### Normalisation`, `### Hyphenation`, `### Correction` and `### Interpretation`, each followed by at least one sentence or by `Not applicable.`. The section `## Entries` holds one entry per kind of mark, headed `### ` and the key in backticks, the key being the element name as in the registry, followed by fixed attribute values as `[@type="stanza"]` where those values define the kind. An entry consists of list items of one line each, written `- Field: text`, with the fields `Guidelines` (link to the page of the element in the versioned Guidelines), `Meaning here` (one sentence starting with a verb), `Applies to`, `Does not apply to`, `Attribute`, `Example`, `Counter-example`, `Borderline` and `Decided by` (role, date). An attribute is written `- Attribute ` with its name in backticks, a colon and its meaning, and beneath it, indented by two spaces, `- Value ` with each allowed value in backticks, a colon and its meaning, or `- Register:` and the register a reference points into. Without value lines the attribute takes any value the schema allows. `Example`, `Counter-example`, `Borderline` and `Attribute` may repeat. Key, `Guidelines`, `Meaning here`, `Applies to` and one `Example` with its location in the sources are mandatory, and everything else is filled when the texts need it. HTML comments are ignored.

<!-- The agent looks at the sources, proposes entries from real passages and looks up each chosen element in the Guidelines, and the people of the project decide. An element the texts do not need gets no entry. Each entry needs a real example with its location, and a counter-example shows the border. A borderline case is written with its decision. -->

## Practice

<!-- Answer each question for the whole edition, or write "Not applicable." -->

### Normalisation

<!-- Are spelling, punctuation, capitals, abbreviations and special characters kept as in the source or normalised? Which characters are written how? -->

[...]

### Hyphenation

<!-- Are words divided at the end of a line kept, joined or marked? -->

[...]

### Correction

<!-- Are errors of the source corrected, and if so, is the correction recorded? -->

[...]

### Interpretation

<!-- How far does markup go beyond the text: which kinds of meaning are marked, which are not? -->

[...]

## Entries

<!-- One entry per key. Copy the block, delete the lines a key does not need, keep the field names exactly. -->

### `[element]`

- Guidelines: [link to ref-ELEMENT.html of the versioned Guidelines]
- Meaning here: [Verb ... one sentence]
- Applies to: [what in these texts is marked with it]
- Does not apply to: [what looks similar and is not marked]
- Attribute `[name]`: [meaning here]
  - Value `[value]`: [meaning here]
- Example: `[text as in the source]` ([location])
- Counter-example: `[text as in the source]` ([location]), [why not]
- Borderline: [case and location]. Decision: [what is done and why]
- Decided by: [role], [YYYY-MM-DD]
